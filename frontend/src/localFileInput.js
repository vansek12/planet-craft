// Read and send only one slice at a time. Even Tauri's JSON fallback is bounded.
const MAX = 256 * 1024 ** 2, CHUNK = 512 * 1024;
export async function uploadLocalFile(invoke, file, meta, ru, makeId=()=>crypto.randomUUID(), review=null) {
  if (!Number.isSafeInteger(file.size) || file.size<1 || file.size>MAX)
    throw new Error(ru?'Выберите непустой файл размером до 256 МиБ.':'Choose a nonempty file up to 256 MiB.');
  const id=makeId();
  try { await invoke('begin_local_input',{id,meta:{...meta,name:file.name,size:file.size}}); }
  catch(e) {
    if(String(e).includes('LOCAL_INPUT_BUSY')) throw new Error(ru?'Уже идёт импорт другого файла. Дождитесь его завершения.':'Another file is being imported. Wait for it to finish.');
    throw e;
  }
  try {
    for(let offset=0;offset<file.size;offset+=CHUNK){
      const bytes=new Uint8Array(await file.slice(offset,offset+CHUNK).arrayBuffer());
      await invoke('append_local_input',bytes,{headers:{'x-pc-input':id,'x-pc-offset':String(offset)}});
    }
    if(review && !meta.folder){
      const preview=await invoke('preview_local_pack',{id});
      if(!await review(preview)) throw new Error('PACK_CANCELLED');
    }
    return await invoke('finish_local_input',{id});
  } catch(e) {
    try { await invoke('cancel_local_input',{id}); } catch {}
    throw e;
  }
}
