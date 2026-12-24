//! On-demand, read-only hardware inventory. No background polling, driver
//! changes, registry writes, or guesses about Minecraft's active adapter.
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ProcessPriority {
    #[default]
    Normal,
    High,
    Economy,
}

// These are CreateProcess priority-class flags, not thread affinity or
// global scheduling changes. Explicit NORMAL also prevents inheriting a
// lowered priority from a resource-saving launcher.
#[cfg(windows)]
pub(crate) fn priority_creation_flags(priority: &ProcessPriority) -> u32 {
    use windows::Win32::System::Threading::{
        BELOW_NORMAL_PRIORITY_CLASS, HIGH_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
    };
    match priority {
        ProcessPriority::Normal => NORMAL_PRIORITY_CLASS.0,
        ProcessPriority::High => HIGH_PRIORITY_CLASS.0,
        ProcessPriority::Economy => BELOW_NORMAL_PRIORITY_CLASS.0,
    }
}

#[derive(Clone, Debug, Serialize)]
struct GpuInfo {
    name: String,
    dedicated_video_memory_bytes: Option<u64>,
    shared_system_memory_bytes: Option<u64>,
    driver_version: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
struct MonitorInfo {
    name: String,
    width_px: Option<u32>,
    height_px: Option<u32>,
    refresh_hz: Option<u32>,
}

#[derive(Clone, Debug, Default, Serialize)]
struct StorageInfo {
    // OS volume class and its reported seek penalty, not an inferred media
    // model (USB/storage spaces/virtual volumes can hide the actual disk).
    drive_type: Option<&'static str>,
    seek_penalty: Option<bool>,
    available_bytes: Option<u64>,
    total_bytes: Option<u64>,
}

#[derive(Clone, Debug, Default, Serialize)]
struct PowerInfo {
    source: Option<&'static str>,
    battery_percent: Option<u8>,
    battery_saver: Option<bool>,
}

#[derive(Clone, Debug, Default)]
struct StaticHardware {
    cpu_name: Option<String>,
    architecture: Option<&'static str>,
    physical_cores: Option<u32>,
    logical_cores: Option<u32>,
    gpus: Option<Vec<GpuInfo>>,
    storage: StorageInfo,
    sampled_at_ms: u64,
}

#[derive(Debug, Serialize)]
pub(crate) struct HardwareInfo {
    cpu_name: Option<String>,
    architecture: Option<&'static str>,
    physical_cores: Option<u32>,
    logical_cores: Option<u32>,
    ram_total_mb: Option<u64>,
    ram_available_mb: Option<u64>,
    gpus: Option<Vec<GpuInfo>>,
    monitor: Option<MonitorInfo>,
    storage: StorageInfo,
    power: PowerInfo,
    gpu_preference_support: &'static str,
    process_priority_support: bool,
    static_sampled_at_ms: u64,
    sampled_at_ms: u64,
}

fn unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub(crate) fn memory_mb() -> (Option<u64>, Option<u64>) {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut status = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        // Initialized Win32 record with the documented structure length.
        if unsafe { GlobalMemoryStatusEx(&mut status) }.is_ok() && status.ullTotalPhys > 0 {
            return (
                Some(status.ullTotalPhys >> 20),
                Some(status.ullAvailPhys.min(status.ullTotalPhys) >> 20),
            );
        }
    }
    (None, None)
}

#[cfg(windows)]
fn utf16_name(data: &[u16]) -> Option<String> {
    let count = data.iter().position(|v| *v == 0).unwrap_or(data.len());
    let name = String::from_utf16_lossy(&data[..count]);
    let name = name.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

// The driver-version value is a four-part packed Windows version. It is
// reported as provided by DXGI, not a marketing version/name.
#[cfg(any(windows, test))]
fn driver_version(packed: i64) -> Option<String> {
    let v = packed as u64;
    (v != 0 && v != u64::MAX).then(|| {
        format!("{}.{}.{}.{}", v >> 48, (v >> 32) & 0xffff, (v >> 16) & 0xffff, v & 0xffff)
    })
}

#[cfg(any(windows, test))]
fn count_core_records(bytes: &[u8]) -> Option<u32> {
    // GetLogicalProcessorInformationEx returns variable-length records, not
    // a fixed-size Rust slice. Read only the documented common header.
    let mut offset = 0usize;
    let mut cores = 0u32;
    while offset < bytes.len() {
        let header = bytes.get(offset..offset.checked_add(8)?)?;
        let relationship = u32::from_ne_bytes(header[..4].try_into().ok()?);
        let size = u32::from_ne_bytes(header[4..8].try_into().ok()?) as usize;
        if relationship != 0 || size < 8 || size > bytes.len() - offset {
            return None;
        }
        offset += size;
        cores = cores.checked_add(1)?;
    }
    (cores > 0).then_some(cores)
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::{os::windows::ffi::OsStrExt, path::PathBuf, sync::{Mutex, OnceLock}, time::{Duration, Instant}};
    use windows::{
        core::{Interface, PCWSTR},
        Win32::{
            Foundation::{CloseHandle, HWND},
            Graphics::{
                Direct3D10::ID3D10Device,
                Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, DXGI_ERROR_NOT_FOUND},
                Gdi::{
                    EnumDisplayDevicesW, EnumDisplaySettingsW, GetMonitorInfoW, MonitorFromWindow,
                    DEVMODEW, DISPLAY_DEVICEW, DM_DISPLAYFREQUENCY, DM_PELSHEIGHT, DM_PELSWIDTH,
                    ENUM_CURRENT_SETTINGS, MONITORINFOEXW, MONITOR_DEFAULTTONULL,
                },
            },
            Storage::FileSystem::{
                CreateFileW, GetDriveTypeW, GetVolumeNameForVolumeMountPointW, GetVolumePathNameW,
                FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
                OPEN_EXISTING,
            },
            System::{
                IO::DeviceIoControl,
                Ioctl::{
                    IOCTL_STORAGE_QUERY_PROPERTY, STORAGE_PROPERTY_QUERY, StorageDeviceSeekPenaltyProperty,
                    PropertyStandardQuery,
                },
                Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS},
                SystemInformation::{
                    GetLogicalProcessorInformationEx, RelationProcessorCore,
                    IMAGE_FILE_MACHINE, IMAGE_FILE_MACHINE_AMD64, IMAGE_FILE_MACHINE_ARM64,
                    IMAGE_FILE_MACHINE_ARMNT, IMAGE_FILE_MACHINE_I386,
                },
                Threading::{GetActiveProcessorCount, GetCurrentProcess, IsWow64Process2, ALL_PROCESSOR_GROUPS},
            },
        },
    };

    pub(super) fn architecture() -> Option<&'static str> {
        let mut process = IMAGE_FILE_MACHINE::default();
        let mut native = IMAGE_FILE_MACHINE::default();
        // Native machine type, independent of x64/x86 emulation on ARM64.
        unsafe { IsWow64Process2(GetCurrentProcess(), &mut process, Some(&mut native)) }.ok()?;
        match native {
            IMAGE_FILE_MACHINE_AMD64 => Some("x64"),
            IMAGE_FILE_MACHINE_ARM64 => Some("arm64"),
            IMAGE_FILE_MACHINE_I386 => Some("x86"),
            IMAGE_FILE_MACHINE_ARMNT => Some("arm"),
            _ => None,
        }
    }

    fn cpu_name() -> Option<String> {
        use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
        // Read-only, volatile machine hardware description; no system edits.
        let key = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0").ok()?;
        let raw: String = key.get_value("ProcessorNameString").ok()?;
        let name = raw.trim();
        (!name.is_empty() && name.len() <= 256).then(|| name.to_owned())
    }

    fn cores() -> (Option<u32>, Option<u32>) {
        // Count all groups, not only the group/affinity of the launcher.
        let logical = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) };
        let logical = (logical > 0).then_some(logical);
        let mut length = 0u32;
        // The size-probe intentionally has no output buffer.
        let _ = unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, None, &mut length) };
        for _ in 0..2 {
            if length == 0 || length > 4 * 1024 * 1024 {
                break;
            }
            // Aligned storage, initialized before passing it to Win32.
            let mut storage = vec![0u64; (length as usize + 7) / 8];
            let capacity = storage.len() * 8;
            let result = unsafe {
                GetLogicalProcessorInformationEx(
                    RelationProcessorCore, Some(storage.as_mut_ptr().cast()), &mut length)
            };
            if result.is_ok() && (length as usize) <= capacity {
                // All allocated bytes were initialized before the call. Only
                // the returned byte count is examined, without unaligned casts.
                let bytes = unsafe {
                    std::slice::from_raw_parts(storage.as_ptr().cast::<u8>(), length as usize)
                };
                let physical = count_core_records(bytes)
                    .filter(|n| logical.is_none_or(|l| *n <= l));
                return (physical, logical);
            }
            // Topology could change between calls; retry only on a resized
            // buffer (bounded to two attempts and a sane allocation cap).
            if (length as usize) <= capacity {
                break;
            }
        }
        (None, logical)
    }

    fn gpus() -> Option<Vec<GpuInfo>> {
        let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1() }.ok()?;
        let mut result = Vec::new();
        // Enumerate adapters, not processes: this cannot determine the
        // actual Minecraft OpenGL rendering device.
        for index in 0..64 {
            let adapter = match unsafe { factory.EnumAdapters1(index) } {
                Ok(a) => a,
                Err(err) if err.code() == DXGI_ERROR_NOT_FOUND => return Some(result),
                Err(_) => return None,
            };
            let desc = unsafe { adapter.GetDesc1() }.ok()?;
            if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
                continue;
            }
            let name = utf16_name(&desc.Description)?;
            // Microsoft documents CheckInterfaceSupport for D3D10.x;
            // it reports a driver package version where supported.
            let driver = unsafe { adapter.CheckInterfaceSupport(&ID3D10Device::IID) }
                .ok().and_then(driver_version);
            result.push(GpuInfo {
                name,
                // On an UMA adapter zero dedicated bytes is meaningful.
                dedicated_video_memory_bytes: Some(desc.DedicatedVideoMemory as u64),
                shared_system_memory_bytes: Some(desc.SharedSystemMemory as u64),
                driver_version: driver,
            });
        }
        // Do not call a capped enumeration a complete inventory.
        None
    }

    fn storage(base: &Path) -> StorageInfo {
        let mut result = StorageInfo::default();
        let wide: Vec<u16> = base.as_os_str().encode_wide().chain([0]).collect();
        if wide[..wide.len() - 1].contains(&0) { return result; }
        let mut mount = [0u16; 32768];
        if unsafe { GetVolumePathNameW(PCWSTR(wide.as_ptr()), &mut mount) }.is_err() {
            return result;
        }
        // GetDriveTypeW documented DRIVE_REMOVABLE/FIXED/REMOTE/CDROM/RAMDISK.
        result.drive_type = match unsafe { GetDriveTypeW(PCWSTR(mount.as_ptr())) } {
            2 => Some("removable"),
            3 => Some("fixed"),
            4 => Some("network"),
            5 => Some("optical"),
            6 => Some("ramdisk"),
            _ => None,
        };
        // Never open removable, optical or network media for detection.
        if result.drive_type != Some("fixed") { return result; }
        let mut volume = [0u16; 512];
        if unsafe {
            GetVolumeNameForVolumeMountPointW(PCWSTR(mount.as_ptr()), &mut volume)
        }.is_err() { return result; }
        let Some(end) = volume.iter().position(|v| *v == 0) else { return result };
        if end == 0 || volume[end - 1] != b'\\' as u16 { return result; }
        // Use the documented volume GUID without its terminating backslash
        // to access device properties. No read/write access is requested.
        volume[end - 1] = 0;
        let Ok(handle) = (unsafe {
            CreateFileW(
                PCWSTR(volume.as_ptr()), 0,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, None,
                OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None,
            )
        }) else { return result };
        let query = STORAGE_PROPERTY_QUERY {
            PropertyId: StorageDeviceSeekPenaltyProperty,
            QueryType: PropertyStandardQuery,
            AdditionalParameters: [0],
        };
        // Parse the documented descriptor header and BOOLEAN from a byte
        // buffer, rather than trusting a foreign non-Rust bool value.
        let mut descriptor = [0u8; 12];
        let mut returned = 0;
        let status = unsafe {
            DeviceIoControl(
                handle, IOCTL_STORAGE_QUERY_PROPERTY,
                Some((&query as *const STORAGE_PROPERTY_QUERY).cast()),
                std::mem::size_of::<STORAGE_PROPERTY_QUERY>() as u32,
                Some(descriptor.as_mut_ptr().cast()), descriptor.len() as u32,
                Some(&mut returned), None,
            )
        };
        let _ = unsafe { CloseHandle(handle) };
        if status.is_ok() {
            result.seek_penalty = seek_penalty_descriptor(&descriptor, returned as usize);
        }
        result
    }

    pub(super) fn monitor(raw: Option<isize>) -> Option<MonitorInfo> {
        let raw = raw?;
        let hmonitor = unsafe {
            MonitorFromWindow(HWND(raw as *mut std::ffi::c_void), MONITOR_DEFAULTTONULL)
        };
        if hmonitor.0.is_null() { return None; }
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if !unsafe { GetMonitorInfoW(hmonitor, (&mut info as *mut MONITORINFOEXW).cast()) }.as_bool() {
            return None;
        }
        let dev = PCWSTR(info.szDevice.as_ptr());
        let device_name = utf16_name(&info.szDevice)?;
        let mut mode = DEVMODEW {
            dmSize: std::mem::size_of::<DEVMODEW>() as u16,
            ..Default::default()
        };
        let mode_ok = unsafe { EnumDisplaySettingsW(dev, ENUM_CURRENT_SETTINGS, &mut mode) }.as_bool();
        let has = |flag: u32| mode_ok && mode.dmFields.0 & flag != 0;
        // EnumDisplaySettings returns physical pixel mode and a nominal Hz;
        // 0/1 mean the hardware default, not an actual 0- or 1-Hz mode.
        let width_px = (has(DM_PELSWIDTH.0) && mode.dmPelsWidth > 0).then_some(mode.dmPelsWidth);
        let height_px = (has(DM_PELSHEIGHT.0) && mode.dmPelsHeight > 0).then_some(mode.dmPelsHeight);
        let refresh_hz = (has(DM_DISPLAYFREQUENCY.0) && mode.dmDisplayFrequency > 1)
            .then_some(mode.dmDisplayFrequency);
        let mut name = None;
        // Use a friendly monitor name when Windows exposes one.
        for i in 0..16 {
            let mut device = DISPLAY_DEVICEW {
                cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
                ..Default::default()
            };
            if !unsafe { EnumDisplayDevicesW(dev, i, &mut device, 0) }.as_bool() { break; }
            // DISPLAY_DEVICE_ACTIVE is the monitor-present flag.
            if device.StateFlags.0 & 1 != 0 {
                name = utf16_name(&device.DeviceString);
                if name.is_some() { break; }
            }
        }
        Some(MonitorInfo { name: name.unwrap_or(device_name), width_px, height_px, refresh_hz })
    }

    pub(super) fn power() -> PowerInfo {
        let mut value = SYSTEM_POWER_STATUS::default();
        if unsafe { GetSystemPowerStatus(&mut value) }.is_err() { return PowerInfo::default(); }
        let battery = value.BatteryFlag != 255 && value.BatteryFlag & 128 == 0;
        PowerInfo {
            source: match value.ACLineStatus { 0 => Some("battery"), 1 => Some("ac"), _ => None },
            battery_percent: (battery && value.BatteryLifePercent <= 100).then_some(value.BatteryLifePercent),
            battery_saver: match value.SystemStatusFlag {
                // This flag is defined on Windows 10 and later.
                0 => Some(false), 1 => Some(true), _ => None,
            },
        }
    }

    struct Cached {
        base: PathBuf,
        collected: Instant,
        info: StaticHardware,
    }
    static CACHE: OnceLock<Mutex<Option<Cached>>> = OnceLock::new();

    pub(super) fn static_hardware(base: &Path, force: bool) -> StaticHardware {
        // Called only on a blocking worker, and only when performance UI
        // explicitly invokes the command. No timer or startup enumeration.
        let mut cache = CACHE.get_or_init(|| Mutex::new(None)).lock().unwrap_or_else(|e| e.into_inner());
        if let Some(item) = cache.as_ref() {
            if item.base == base && (!force || item.collected.elapsed() < Duration::from_secs(2)) {
                return item.info.clone();
            }
        }
        let (physical_cores, logical_cores) = cores();
        let value = StaticHardware {
            cpu_name: cpu_name(),
            architecture: architecture(),
            physical_cores,
            logical_cores,
            gpus: gpus(),
            storage: storage(base),
            sampled_at_ms: unix_ms(),
        };
        *cache = Some(Cached { base: base.to_owned(), collected: Instant::now(), info: value.clone() });
        value
    }
}

#[cfg(any(windows, test))]
fn seek_penalty_descriptor(bytes: &[u8], returned: usize) -> Option<bool> {
    if returned < 9 || returned > bytes.len() { return None; }
    let version = u32::from_ne_bytes(bytes.get(0..4)?.try_into().ok()?);
    let size = u32::from_ne_bytes(bytes.get(4..8)?.try_into().ok()?);
    if version < 9 || size < 9 || size as usize > returned { return None; }
    match bytes[8] { 0 => Some(false), 1 => Some(true), _ => None }
}

pub(crate) fn collect(base: &Path, hwnd: Option<isize>, refresh: bool) -> HardwareInfo {
    #[cfg(windows)]
    let (fixed, monitor, power, gpu_preference_support) = (
        platform::static_hardware(base, refresh),
        platform::monitor(hwnd),
        platform::power(),
        "windows_settings",
    );
    #[cfg(not(windows))]
    let (fixed, monitor, power, gpu_preference_support) = {
        let _ = (hwnd, refresh);
        (StaticHardware::default(), None, PowerInfo::default(), "unsupported")
    };
    let (ram_total_mb, ram_available_mb) = memory_mb();
    // Reuse the existing quota-aware free/total volume query. Never run
    // recursive storage statistics just to display these two numbers.
    let (available_bytes, total_bytes) = crate::volume_storage_bytes(base);
    let storage = StorageInfo { available_bytes, total_bytes, ..fixed.storage };
    HardwareInfo {
        cpu_name: fixed.cpu_name,
        architecture: fixed.architecture,
        physical_cores: fixed.physical_cores,
        logical_cores: fixed.logical_cores,
        ram_total_mb,
        ram_available_mb,
        gpus: fixed.gpus,
        monitor,
        storage,
        power,
        gpu_preference_support,
        process_priority_support: cfg!(windows),
        static_sampled_at_ms: fixed.sampled_at_ms,
        sampled_at_ms: unix_ms(),
    }
}

#[tauri::command]
pub(crate) async fn get_hardware_info(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, crate::AppState>,
    refresh: Option<bool>,
) -> Result<HardwareInfo, String> {
    let base = state.base_dir.clone();
    #[cfg(windows)]
    let raw = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let raw = { let _ = window; None };
    tokio::task::spawn_blocking(move || collect(&base, raw, refresh.unwrap_or(false)))
        .await.map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn open_gpu_preferences() -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::{
            core::{w, PCWSTR},
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        };
        // This is the documented Windows Graphics settings hand-off, not
        // an undocumented registry setter nor an actual GPU selection.
        // Called by an explicit UI button only. No path/URI input accepted.
        let handle = unsafe {
            ShellExecuteW(
                None, w!("open"), w!("ms-settings:display-advancedgraphics"),
                PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL,
            )
        };
        if handle.0 as isize > 32 { return Ok(()); }
        return Err("GRAPHICS_SETTINGS_UNAVAILABLE".into());
    }
    #[cfg(not(windows))]
    Err("GRAPHICS_SETTINGS_UNAVAILABLE".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardware_core_count_checks_variable_record_boundaries() {
        fn record(size: u32) -> Vec<u8> {
            let mut data = vec![0u8; size as usize];
            data[4..8].copy_from_slice(&size.to_ne_bytes());
            data
        }
        let mut bytes = record(48);
        bytes.extend(record(56));
        assert_eq!(count_core_records(&bytes), Some(2));
        bytes.pop();
        assert_eq!(count_core_records(&bytes), None);
        assert_eq!(count_core_records(&[]), None);
        assert_eq!(count_core_records(&[0; 8]), None);
        let mut other = record(48); other[0] = 1;
        assert_eq!(count_core_records(&other), None);
    }

    #[test]
    fn hardware_driver_version_and_seek_penalty_use_reported_values() {
        assert_eq!(driver_version((31i64 << 48) | (0 << 32) | (15 << 16) | 5123), Some("31.0.15.5123".into()));
        assert_eq!(driver_version(0), None);
        let mut data = [0u8; 12];
        data[..4].copy_from_slice(&12u32.to_ne_bytes());
        data[4..8].copy_from_slice(&12u32.to_ne_bytes());
        assert_eq!(seek_penalty_descriptor(&data, 12), Some(false));
        data[8] = 1;
        assert_eq!(seek_penalty_descriptor(&data, 12), Some(true));
        data[8] = 2;
        assert_eq!(seek_penalty_descriptor(&data, 12), None);
        assert_eq!(seek_penalty_descriptor(&data, 8), None);
    }

    #[test]
    fn hardware_priority_has_safe_enum_and_rejects_realtime() {
        assert_eq!(ProcessPriority::default(), ProcessPriority::Normal);
        for text in ["normal", "high", "economy"] {
            let priority: ProcessPriority = serde_json::from_str(&format!("\"{text}\"")).unwrap();
            assert_eq!(serde_json::to_string(&priority).unwrap(), format!("\"{text}\""));
        }
        assert!(serde_json::from_str::<ProcessPriority>("\"realtime\"").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn hardware_reads_real_local_machine_and_reuses_static_cache() {
        let base = tempfile::tempdir().unwrap();
        let first = collect(base.path(), None, false);
        assert!(first.ram_total_mb.is_some());
        assert!(first.ram_available_mb <= first.ram_total_mb);
        assert!(first.logical_cores.is_some());
        assert!(first.physical_cores.is_none_or(|n| n <= first.logical_cores.unwrap()));
        assert!(first.monitor.is_none()); // no fabricated monitor without a window
        assert!(first.storage.total_bytes.is_some());
        assert!(first.storage.available_bytes <= first.storage.total_bytes);
        let second = collect(base.path(), None, false);
        assert_eq!(first.static_sampled_at_ms, second.static_sampled_at_ms);
        assert!(second.sampled_at_ms >= first.sampled_at_ms);
        assert_eq!(second.gpu_preference_support, "windows_settings");
        // This is inventory; there is deliberately no field claiming an
        // active Minecraft GPU and no test opens settings/writes registry.
        let json = serde_json::to_value(&second).unwrap();
        assert!(json.get("actual_game_gpu").is_none());
        eprintln!(
            "hardware RAM total/available {:?}/{:?} MiB, cores {:?}/{:?}, adapters {:?}, disk {:?}, power {:?}",
            second.ram_total_mb, second.ram_available_mb, second.physical_cores,
            second.logical_cores, second.gpus.as_ref().map(Vec::len),
            (second.storage.drive_type, second.storage.seek_penalty), second.power.source
        );
    }

    #[cfg(windows)]
    #[test]
    fn hardware_priority_applies_only_to_an_owned_child() {
        use std::{os::windows::{process::CommandExt, io::AsRawHandle}, process::Command};
        use windows::Win32::{Foundation::HANDLE, System::Threading::GetPriorityClass};
        let executable = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32").join("cmd.exe");
        for priority in [ProcessPriority::Normal, ProcessPriority::High, ProcessPriority::Economy] {
            let flags = priority_creation_flags(&priority);
            let mut child = Command::new(&executable).args(["/d", "/c", "exit", "0"])
                .creation_flags(0x0800_0000 | flags).spawn().unwrap();
            let actual = unsafe { GetPriorityClass(HANDLE(child.as_raw_handle())) };
            let status = child.wait().unwrap();
            assert!(status.success());
            assert_eq!(actual, flags);
        }
    }
}
