import {canonicalHelpTopic,helpLabel} from './contextHelpLabels.js';
// Central, original bilingual descriptions. Compatibility and measured results
// take priority over generic recommendations. No inferred system capabilities.
const entries={
java:[
 ['Среда выполнения Minecraft Java Edition.','Оставьте автоматический выбор.','Метаданные игры и загрузчика важнее общей таблицы версий: новая Java не обязательно совместимее или быстрее.'],
 ['The runtime Minecraft Java Edition needs.','Keep automatic selection.','Game and loader metadata take priority over a generic version table. Newer Java is not necessarily more compatible or faster.'],'game'],
jdk:[
 ['Java с компилятором и средствами диагностики.','Для игры достаточно совместимой среды выполнения.','JDK удобен для разработки, его дополнительные инструменты занимают место.'],
 ['Java with compiler and diagnostic tools.','A compatible runtime is sufficient for play.','A JDK is useful for development; additional tools take disk space.'],'game'],
jre:[
 ['Компоненты Java, необходимые для запуска программ.','Используйте совместимую среду из доверенного источника.','Современные дистрибутивы могут не выпускать отдельную JRE; JDK также запускает игру.'],
 ['Java components needed to run programs.','Use a compatible runtime from a trusted source.','Modern distributors may not ship a separate JRE; a JDK can run the game too.'],'game'],
jvm:[
 ['Исполняет код игры и управляет памятью.','Стандартные параметры Minecraft — безопасная отправная точка.','JVM компилирует код по мере работы и очищает ненужные объекты; изменения могут влиять на паузы и время кадра.'],
 ['Executes game code and manages memory.','Minecraft defaults are the safest starting point.','The JVM compiles code as it runs and collects unused objects; changes can affect pauses and frame times.'],'game'],
javaDistribution:[
 ['Конкретная сборка совместимой Java: официальный runtime, Temurin, Microsoft OpenJDK и др.','Автоматический или последний рабочий вариант.','Поддержка GC, архитектур и лицензии различаются; ни один поставщик не гарантирует лучший FPS для всех сборок.'],
 ['A build of compatible Java: official runtime, Temurin, Microsoft OpenJDK and others.','Automatic or the last working runtime.','Collectors, architectures and licenses vary; no provider guarantees better FPS for every build.'],'game'],
javaArchitecture:[
 ['Тип машинного кода: x86, x64 или ARM64.','Выбирайте совместимую архитектуру системы и игры.','32-битная Java ограничивает адресное пространство; несовпадение может мешать загрузке нативных библиотек.'],
 ['Machine-code architecture: x86, x64 or ARM64.','Match the system and game requirements.','32-bit Java has a smaller address space; a mismatch can prevent native libraries from loading.'],'game'],
javaVersion:[
 ['Основная версия среды, например 8, 17, 21 или 25.','Используйте официально требуемую или совместимую версию.','Метаданные игры и загрузчика имеют приоритет. Обновляйте исправления внутри совместимой ветки.'],
 ['Major runtime release, such as 8, 17, 21 or 25.','Use the official requirement or a compatible version.','Actual game and loader metadata take priority. Prefer updates within the compatible release.'],'game'],
javaPath:[
 ['Файл java.exe или javaw.exe для запуска сборки.','Пустой путь — автоматический выбор.','Ручной выбор полезен для проверки конкретной среды. Проверьте версию и архитектуру; сохраняйте рабочую Java.'],
 ['The java.exe or javaw.exe used to launch a build.','Leave empty for automatic selection.','Manual selection is useful for testing a runtime. Verify version and architecture; keep a working Java.'],'game'],
gc:[
 ['Java освобождает память от ненужных объектов.','Оставьте стандартный или автоматический режим без измерений.','Выбор GC влияет на паузы, CPU и память. Поддержка зависит от Java; короткие паузы не гарантируют высокий FPS.'],
 ['Java frees memory used by unneeded objects.','Keep default or automatic unless measurements justify a change.','GC affects pauses, CPU and memory. Support depends on Java; shorter pauses do not guarantee higher FPS.'],'game'],
g1gc:[
 ['Сборщик делит кучу на области, балансируя паузы и производительность.','Консервативный вариант при поддержке Java.','Измеряйте паузы и время кадра: большой объём живых объектов всё равно может создавать задержки.'],
 ['Region-based collector balancing pauses and throughput.','A conservative option when supported.','Measure pauses and frame times; large live object sets can still cause stalls.'],'game'],
zgc:[
 ['Сборщик с короткими паузами; большая часть очистки идёт параллельно с игрой.','Пробуйте при измеренных паузах и поддержке Java.','Может использовать дополнительные CPU и память. Непоколенческий режим удалён с Java 24.'],
 ['Low-pause collector that does much of its work concurrently.','Try when GC pauses are measured and Java supports it.','May use extra CPU and memory. Non-generational mode was removed in Java 24.'],'game'],
generationalZgc:[
 ['Разделяет объекты по возрасту, чаще очищая короткоживущие данные.','Сравните измерения на совместимой Java.','В Java 21–22 нужен -XX:+ZGenerational, с 23 режим по умолчанию, с Java 24 он единственный для ZGC.'],
 ['Separates objects by age to collect short-lived data more often.','Compare measurements on a compatible JVM.','Java 21–22 use -XX:+ZGenerational; default since 23 and the only ZGC mode since 24.'],'game'],
shenandoah:[
 ['Альтернативный сборщик с короткими паузами.','Только после проверки поддержки и сравнения.','Доступность зависит от дистрибутива и версии Java; конкурентная очистка может увеличивать нагрузку CPU.'],
 ['Alternative low-pause collector.','Use after checking support and comparing measurements.','Availability varies by Java distributor and release; concurrent collection may increase CPU load.'],'game'],
parallelGc:[
 ['Ориентирован на общую пропускную способность очистки.','Экспериментальный; стандартный режим безопаснее без замеров.','Очистка может останавливать игровые потоки дольше. Высокая пропускная способность не всегда означает плавность.'],
 ['Collector focused on total collection throughput.','Experimental; defaults are safer without measurements.','Collection may stop game threads for longer. High throughput does not necessarily mean smooth frames.'],'game'],
jvmArgs:[
 ['Параметры, передаваемые Java при запуске.','Меняйте только понятные совместимые флаги.','Не копируйте серверные наборы в клиент; конфликты и дубли могут сорвать запуск. Сохраняйте последнюю рабочую конфигурацию.'],
 ['Options passed to Java at startup.','Change only understood, compatible flags.','Do not copy server flag packs into the client. Conflicts and duplicates can break startup; keep the last working configuration.'],'game'],
gcLogging:[
 ['Записи о работе GC, паузах и размерах кучи.','Включайте для диагностики и сравнений.','Журнал занимает место и добавляет нагрузку записи; отсутствие событий GC не исключает других задержек.'],
 ['Records of collection activity, pauses and heap size.','Enable for troubleshooting or comparisons.','Logs consume storage and add write overhead. Missing GC events do not exclude other delays.'],'game'],
heap:[
 ['Область памяти для игровых объектов.','Выделяйте по потребности сборки с запасом для Windows.','Куча — только часть памяти процесса; классы, потоки, буферы и нативные библиотеки требуют дополнительную память.'],
 ['Memory area for game objects.','Allocate according to the build, leaving room for Windows.','Heap is only part of process memory; classes, threads, buffers and native libraries need more.'],'game'],
xms:[
 ['Начальный объём памяти игровых объектов Java.','Умеренный Xms; не приравнивайте его автоматически к Xmx.','Большое начальное выделение уменьшает доступную память; слишком маленькое может потребовать расширения кучи при загрузке.'],
 ['Initial memory for Java game objects.','Keep a moderate value; do not automatically match Xmx.','A large initial heap reduces available memory; a small one may require growing the heap during loading.'],'game'],
xmx:[
 ['Верхняя граница памяти игровых объектов Java.','Используйте обоснованную рекомендацию с запасом для Windows.','Слишком мало — риск частой очистки или ошибок; слишком много — меньше ресурсов другим приложениям. Xmx не ограничивает всю память процесса.'],
 ['Upper memory limit for Java game objects.','Use a justified recommendation and allow Windows headroom.','Too little may cause frequent collection or errors; too much leaves less for other apps. Xmx does not cap total process memory.'],'game'],
nativeMemory:[
 ['Память JVM вне кучи: потоки, код, буферы и библиотеки.','Оставляйте свободный запас сверх Xmx.','Расход зависит от JVM, графики и модов; Xmx не равен полной памяти игры.'],
 ['JVM memory outside the heap: threads, code, buffers and libraries.','Leave free headroom beyond Xmx.','Usage varies with JVM, graphics and mods; Xmx is not total game memory.'],'game'],
ram:[
 ['Память, доступная работающим программам.','Учитывайте свободный объём и встроенную графику.','Часть памяти занята Windows, программами и GPU. Обмен с диском при нехватке RAM может вызвать задержки.'],
 ['Memory available to running applications.','Consider currently available memory and integrated graphics.','Windows, programs and GPUs already use memory. Paging when RAM is low may cause stalls.'],'none'],

fps:[
 ['Число кадров за секунду, усреднённое за измеренный интервал.','Сравнивайте одинаковые сценарии, включая медленные кадры.','События представления могут отличаться от показанных кадров. Средний FPS скрывает редкие задержки.'],
 ['Frames per second averaged over a measured interval.','Compare matching scenarios, including slow frames.','Presentation events can differ from displayed frames. Average FPS hides intermittent stalls.'],'none'],
low1:[
 ['Оценка производительности среди самых медленных 1% кадров.','Сравнивайте с FPS и распределением времени кадров.','В Planet Craft: 1000 / среднее время самых медленных округлённых вверх 1% кадров в мс. Нужно минимум 100 кадров; короткие тесты чувствительны к прогреву.'],
 ['Performance among the slowest 1% of measured frames.','Compare with average FPS and frame-time distribution.','Planet Craft uses 1000 / mean time (ms) of the slowest ceil(1% × N) frames. At least 100 frames are required; short captures are sensitive to warm-up.'],'none'],
low01:[
 ['Оценка самых редких медленных кадров: 0,1% измерения.','Используйте достаточно длинный тест; не судите по одной паузе.','Формула: 1000 / среднее время самых медленных округлённых вверх 0,1% кадров в мс. Нужно минимум 1000 кадров; результат чувствителен к фоновым задачам.'],
 ['Performance among the slowest 0.1% of measured frames.','Use a long enough run; do not judge from a single stall.','Formula: 1000 / mean time (ms) of the slowest ceil(0.1% × N) frames. At least 1,000 frames are needed; background activity affects this measurement.'],'none'],
frametime:[
 ['Интервал между измеренными кадрами, мс.','Ищите повторяемые пики и равномерность, не только высокий FPS.','p99 — время кадра с рангом округлённых вверх 99% отсортированных интервалов; меньше обычно лучше. Present и показанные кадры измеряются отдельно.'],
 ['Interval between measured frames, in milliseconds.','Look at repeated spikes and consistency, not only high FPS.','p99 is the time at nearest rank ceil(0.99 × N) of sorted intervals; lower generally means better. Presented and displayed frames are separate measurements.'],'none'],
cpu:[
 ['Выполняет игровую логику, генерацию мира и работу JVM.','Смотрите на нагрузку отдельных потоков вместе со временем кадра.','Низкая общая загрузка не исключает ограничение одним потоком. Частота, нагрев и питание тоже влияют.'],
 ['Runs game logic, world generation and JVM work.','Inspect per-thread load alongside frame times.','Low overall usage can hide a one-thread bottleneck. Clocks, thermals and power also matter.'],'none'],
gpu:[
 ['Обрабатывает графику игры и часть интерфейса лаунчера.','Сравнивайте реальную нагрузку и время кадра.','Фактическая карта и видеопамять могут быть недоступны для измерения. Предпочтение Windows не равно фактическому выбору GPU.'],
 ['Renders the game and parts of the launcher.','Compare actual usage with frame times.','Actual adapter and video-memory data may be unavailable. A Windows preference is not proof of the chosen GPU.'],'none'],
gpuPreference:[
 ['Ручной выбор предпочтительной видеокарты для файла Java в системных настройках Windows.','Полезно при нескольких GPU; оставьте системный выбор, если не уверены.','Лаунчер только открывает настройки Windows. После изменения перезапустите игру; выбор не гарантирован и влияет на другие приложения с тем же Java. Для отката выберите системный режим или удалите приложение из списка.'],
 ['Manual GPU preference for a Java executable in Windows graphics settings.','Useful with multiple GPUs; leave automatic if unsure.','The launcher only opens Windows settings. Restart the game after changing the preference. It is not a guarantee and may affect other apps sharing Java; revert via Let Windows decide or remove the app entry.'],'game'],
processPriority:[
 ['Влияет на порядок предоставления CPU при конкуренции программ.','Стандартный приоритет, если сравнение не показывает пользы другого.','Повышение может ухудшить отзывчивость других процессов и не гарантирует рост FPS. Реальное время не применяется.'],
 ['Influences CPU scheduling when applications compete.','Normal priority unless comparison justifies a different mode.','Raising it may harm responsiveness elsewhere and does not guarantee higher FPS. Real-time priority is not used.'],'game'],
gameMode:[
 ['Уменьшает необязательную фоновую активность лаунчера во время Minecraft.','Оставьте включённым для экономии ресурсов.','Мониторинг процесса, журналы и необходимые уведомления продолжают работать. Экономия не гарантирует увеличение FPS.'],
 ['Reduces optional launcher activity while Minecraft runs.','Keep enabled to conserve resources.','Process monitoring, logs and necessary notifications continue. Saving resources does not guarantee higher game FPS.'],'none'],
hardwareAcceleration:[
 ['Видеокарта выполняет часть рендеринга интерфейса вместо CPU.','Используйте штатный режим WebView2; отдельной настройки ускорения здесь нет.','GPU и буферы используют память, но отключение может повысить CPU и ухудшить отзывчивость.'],
 ['The GPU renders parts of the interface instead of the CPU.','Use the default WebView2 rendering mode; there is no separate acceleration toggle here.','GPU buffers use memory, but disabling acceleration can increase CPU load and hurt responsiveness.'],'none'],
webview2:[
 ['Движок Microsoft Edge для интерфейса Planet Craft.','Используйте поддерживаемую и обновлённую среду.','Веб-движок использует отдельные процессы браузера, GPU и содержимого; измеряйте их вместе с лаунчером.'],
 ['The Microsoft Edge runtime that renders Planet Craft.','Use a supported and updated runtime.','The engine has separate browser, renderer and GPU processes; include them in launcher measurements.'],'none'],
cache:[
 ['Копии повторно используемых данных, ускоряющие загрузку и запуск.','Очищайте только безопасные кэши при нехватке места или повреждении.','После очистки потребуется повторно получать данные. Миры, настройки и изменяемые файлы — не безопасный кэш.'],
 ['Reusable copies of data that speed up loading and startup.','Clear only safe caches when space is needed or corruption occurs.','Data will need fetching again. Worlds, settings and mutable files are not safe cache data.'],'none'],
virtualization:[
 ['Большой список может отрисовывать только видимые строки и небольшой запас.','В текущих списках лаунчера виртуализация не применяется ради надёжной прокрутки и фокуса.','Порядок, поиск, операции над всеми файлами и прокрутка должны сохраняться. Игровое содержимое не меняется.'],
 ['Large lists can render only visible rows plus a small buffer.','Launcher lists currently do not use virtualization, preserving scroll and keyboard focus.','Order, search, actions on all files and scrolling must stay intact. Game content does not change.'],'none'],
backgroundTasks:[
 ['Загрузки, синхронизация и обслуживание без ручного действия.','Ограничивайте необязательную работу при игре.','Важные сохранения, ошибки и события завершения продолжают обрабатываться; тяжёлую необязательную работу можно отложить.'],
 ['Downloads, synchronization and maintenance without direct interaction.','Limit nonessential work while playing.','Important saves, errors and completion events continue; expensive optional work can be deferred.'],'none'],
parallelDownloads:[
 ['Сколько файлов можно получать одновременно.','Начните со стандартного лимита; уменьшайте при нестабильной сети или во время игры.','Высокий лимит увеличивает конкуренцию за ресурсы. Отдельный предел MiB/s ограничивает общую скорость загрузок лаунчера, не число файлов; 0 — без ограничения. Не относится к сетевому трафику Minecraft или обновлению лаунчера.'],
 ['How many files can transfer at once.','Start with the default; lower it on unstable connections or while playing.','A higher count increases resource contention. The separate MiB/s cap limits total launcher download bandwidth, not file count; 0 means unlimited. It excludes Minecraft traffic and launcher updating.'],'none'],
storage:[
 ['Использование диска играми, Java, общими ресурсами и служебными файлами.','Проверяйте свободное место перед загрузками и резервным копированием.','Размер папки и реально свободное место — разные величины. Удаление миров не является безопасной очисткой кэша.'],
 ['Disk usage by games, Java, shared resources and service files.','Check free space before downloads and backups.','Directory size and free disk space differ. Removing worlds is not safe cache cleanup.'],'none'],
profiles:[
 ['Согласованные параметры Java, памяти, GC и фоновой нагрузки.','Сравните предлагаемое изменение и сохраните возможность отката.','Экспериментальные параметры могут быть несовместимы; не изменяют графику и не обещают рост FPS без измерений.'],
 ['Coordinated Java, memory, GC and background-load settings.','Review proposed changes and retain a way to restore defaults.','Experiments can be incompatible; profiles do not change game graphics or promise an unmeasured improvement.'],'game'],
recommendations:[
 ['Предложения по совместимости и возможным узким местам.','Проверьте основание, уверенность и последствия.','Требование игры, предположение по железу и измеренный результат имеют разную достоверность; изменения обратимы.'],
 ['Suggestions about compatibility and possible bottlenecks.','Check the basis, confidence and consequences.','Game requirements, hardware assumptions and measurements have different levels of evidence; changes should be reversible.'],'none'],
diagnostics:[
 ['Помогает выяснить ограничения ресурсов и совместимости.','Начните с наблюдаемого симптома и повторяемого измерения.','Отсутствующие показания обозначаются как недоступные, а совпадение показателей не доказывает первопричину.'],
 ['Helps identify resource and compatibility limits.','Start from an observed symptom and a reproducible measurement.','Missing readings are unavailable, not estimated; correlation does not establish a cause.'],'none'],
benchmark:[
 ['Сравнение одной сборки в одинаковых игровых условиях.','Сохраняйте мир, маршрут, графику, разрешение и прогрев JVM.','Доступность зависит от инструмента и API. Недоступные метрики не имитируются; пользовательские миры не меняются автоматически.'],
 ['Performance comparison of the same build under matching conditions.','Keep world, route, graphics, resolution and JVM warm-up consistent.','Depends on tool and API support. Unavailable metrics are not fabricated; user worlds are not altered automatically.'],'none'],
benchmarkDuration:[
 ['Время записи кадров и ресурсов после начала теста.','Выбирайте достаточно длинный повторяемый интервал.','Короткие замеры чувствительны к случайной паузе или загрузке чанков и дают мало данных для 0,1% Low.'],
 ['Time spent collecting frame and resource data.','Use a sufficiently long, repeatable interval.','Short runs are sensitive to stalls or chunk loading and may provide too few frames for 0.1% Low.'],'none'],

liquidGlassEnabled:[
 ['В теме Liquid Glass управляет нативным Acrylic и оптическим преломлением элементов.','Включённый материал использует штатное скругление Windows. Отключите для ручного выбора радиуса.','Зависит от поддержки графики и прозрачности Windows; при недоступности материал упрощается.'],
 ['Controls native Acrylic and optical refraction in the Liquid Glass theme.','When enabled, the material uses standard Windows corners. Switch it off to choose a custom radius.','Depends on graphics support and Windows transparency; an unavailable material uses a simpler fallback.'],'none'],
gradualBlurEnabled:[
 ['Плавно смягчает содержимое у краёв при прокрутке под панелями.','Уменьшайте силу при затруднении чтения или высокой нагрузке.','Несколько оптических слоёв используют GPU. Эффект ограничен видимыми краями и поддержкой графики.'],
 ['Softens scrolling content near edges under floating controls.','Reduce strength if readability or graphics load suffers.','Multiple optical layers use the GPU; the effect is limited to visible edges and graphics support.'],'none'],
ditherEnabled:[
 ['Живая точечная графика карточки последней сборки.','Отключите при экономии графических ресурсов.','Шейдер использует GPU при видимой анимации; в скрытом окне и на паузе декоративное движение останавливается.'],
 ['Living dotted artwork on the last-played build card.','Disable to conserve graphics resources.','The shader uses the GPU during visible animation; hidden or paused windows stop decorative motion.'],'none'],
lightBurstEnabled:[
 ['Короткое выделение подтверждённого успешного действия.','Оставьте для обратной связи или отключите, если отвлекает.','Однократный эффект не изменяет данные и не требует постоянной фоновой отрисовки.'],
 ['A brief highlight following a confirmed successful operation.','Useful for feedback; disable if distracting.','This one-shot effect does not change data or require continuous background rendering.'],'none'],
chromaticGlowEnabled:[
 ['Мягкая цветная подсветка под кнопкой «Играть».','Оставьте включённой, если нравится акцент.','Небольшой оптический слой без движения иконки; отключение не меняет запуска.'],
 ['Soft colored highlight beneath the Play button.','Keep enabled if you like the accent.','A small optical layer with a stationary icon; disabling it does not change launch behavior.'],'none'],
apertureEnabled:[
 ['Раскрывает представление из элемента, который его вызвал.','Оставьте для визуальной непрерывности.','Использует кратковременную маску и реальные поверхности; скрытое представление не требует продолжения анимации.'],
 ['Opens a view from its originating element.','Keep enabled for visual continuity.','Uses a short-lived mask and real surfaces; hidden views do not need ongoing animation.'],'none'],
animatedListEnabled:[
 ['Показывает появление и перестановку видимых элементов.','Оставьте включённой или сокращайте движение при чувствительности.','Дополнительная временная отрисовка не меняет сортировку, выделение и операции.'],
 ['Animates visible items appearing or changing position.','Keep enabled or reduce motion if it causes discomfort.','Temporary paint work does not change sorting, selection or actions.'],'none'],
animatedCountEnabled:[
 ['Плавно обновляет показатели, не меняя точных значений.','Оставьте включённой, если движение помогает читать изменения.','При сокращённом движении и скрытом окне число сразу принимает актуальное значение.'],
 ['Smoothly updates numbers without changing exact values.','Keep enabled if motion helps communicate changes.','Reduced motion and hidden windows settle immediately to the actual value.'],'none'],
morphImageEnabled:[
 ['Плавно меняет фоны и снимки вместо мгновенной замены.','Отключите при ограниченных ресурсах GPU.','Шейдер и текстуры нужны во время перехода; неподвижное изображение не требует непрерывного рендеринга.'],
 ['Smoothly transitions between backgrounds and screenshots.','Disable on constrained GPUs.','Shader and textures are needed during the transition; still images do not require continuous rendering.'],'none'],
cursorReactionEnabled:[
 ['Локальный свет или движение в ответ на указатель.','Отключите, если отвлекает.','Эффект зависит от реального взаимодействия и останавливается вне активного представления.'],
 ['A local highlight or motion in response to the pointer.','Disable if distracting.','The effect depends on real interaction and stops outside the active view.'],'none'],
staggeredMenuEnabled:[
 ['Короткое последовательное появление команд.','Сокращайте движение при необходимости.','Временные анимации не блокируют выбор команд. Отключение сохраняет действия.'],
 ['Short sequential entry of menu actions.','Reduce motion when preferred.','Temporary animations do not block command selection. Disabling them retains actions.'],'none'],
arcMenu:[
 ['Раскладывает действия вокруг компактной кнопки.','Выбирайте дугу или классический список по удобству.','Геометрия ограничена окном; полный список сохраняет команды, которые не помещаются.'],
 ['Arranges visible actions around a compact opener.','Choose the arc or classic list according to preference.','Geometry is limited by the window; the full list retains actions that do not fit.'],'none'],
effectsPreset:[
 ['Сочетание анимаций, оптических материалов и интенсивности.','Сбалансированный профиль — исходное оформление; минимальный экономит ресурсы.','Не влияет на JVM или графику Minecraft. Индивидуальные настройки доступны отдельно.'],
 ['A coordinated set of animation, optical and intensity settings.','Balanced preserves the design; Minimal conserves resources.','Does not change JVM settings or Minecraft graphics. Individual controls remain available.'],'none'],
motion:[
 ['Определяет выразительность анимаций интерфейса.','Системный режим уважает доступность Windows.','Максимальный режим не обходит ограничения ОС, скрытого окна или игрового режима.'],
 ['Controls how much interface motion is allowed.','System mode respects Windows accessibility.','Even maximum motion respects OS restrictions, hidden windows and game-mode limits.'],'none'],
effectSpeed:[
 ['Меняет темп интерфейсных переходов без изменения результата действий.','Стандартное значение 1×.','Очень быстрые переходы труднее читать; это не ускоряет загрузку игры или сеть.'],
 ['Changes interaction tempo without changing the outcome of actions.','Default 1×.','Very fast transitions can be harder to follow; this does not speed up the game or network.'],'none'],
effectIntensity:[
 ['Регулирует выраженность бликов и движения.','Стандартное значение 1×; уменьшайте для более спокойной картинки.','Не меняет содержимое, размеры шрифта и параметры игры; ограничено безопасным диапазоном.'],
 ['Controls prominence of highlights and motion.','Default 1×; lower it for a calmer presentation.','Does not change content, text size or game parameters; bounded to a safe range.'],'none'],
blurDepth:[
 ['Длина зоны постепенного размытия при прокрутке.','Начните со стандартного значения.','Большая область может затрагивать больше пикселей и уменьшать резкую зону; кнопки остаются чёткими.'],
 ['Extent of the progressive blur area when scrolling.','Start with the default.','Larger areas may process more pixels and reduce sharp content space; controls stay crisp.'],'none'],
blurStrength:[
 ['Максимальная интенсивность оптического эффекта у края списка.','Уменьшайте при ограниченной графической производительности или для читаемости.','Параметры разных панелей могут отличаться; не изменяет содержимое и прокрутку.'],
 ['Maximum optical blur near a scrolling edge.','Lower it if readability or graphics resources matter more.','Different panes can have independent strength; this does not change content or scrolling.'],'none'],
glassMatte:[
 ['Чем выше значение, тем прозрачнее тонировка окна. Текст и кнопки остаются читаемыми.','Подберите под обои и контраст текста.','Прозрачность может быть ограничена Windows или отдельной настройкой доступности.'],
 ['Higher values make the window tint more transparent without dimming text or buttons.','Choose according to wallpaper and text contrast.','Transparency can be limited by Windows or the launcher accessibility setting.'],'none'],
reduceTransparency:[
 ['Делает материалы более плотными для читаемости.','Включите, если фон отвлекает или мешает.','Не заменяет контрастность Windows; краевое размытие может настраиваться независимо.'],
 ['Makes materials more opaque for readability.','Enable if the background is distracting.','Does not replace Windows contrast settings; content-edge blur can be configured independently.'],'none'],
sharedData:[
 ['По вашему выбору могут использоваться общие миры, снимки, настройки игры и серверы.','Отключите, если сборкам нужны отдельные игровые данные.','Миры требуют одной версии игры. При отключении общие миры и снимки остаются в прежней папке; конфликты настроек сохраняются в recovery. Общая папка не является резервной копией.'],
 ['Optionally use shared worlds, screenshots, game settings and servers.','Disable if builds need separate game data.','Worlds require the same game version. Disabling leaves shared worlds and screenshots in the shared folder; conflicts are kept in recovery. Sharing is not a backup.'],'game'],
discordRpc:[
 ['Передаёт поддерживаемому Discord сведения о текущем занятии.','Настройте приватность или отключите нежелательное раскрытие активности.','Показ зависит от доступности клиента Discord и выбранных полей; настройка не подтверждает публикацию.'],
 ['Provides current activity to a supported Discord client.','Adjust privacy or disable unwanted disclosure.','Display depends on client availability and enabled fields; the setting does not prove publication.'],'none'],
glassGlintsEnabled:[
 ['Локальные отражения на оптических поверхностях интерфейса.','Оставьте включёнными для утверждённого материала или отключите при отвлекающем блике.','Дополнительная отрисовка зависит от темы, графических возможностей и прозрачности; команды не меняются.'],
 ['Local reflections on optical interface surfaces.','Keep for the intended material or disable if distracting.','Extra rendering depends on theme, graphics and transparency; actions remain unchanged.'],'none'],
appDirectory:[
 ['Место хранения пользовательских сборок и служебных данных.','Используйте доступный локальный диск со свободным местом.','Перед изменением проверьте свободное место и резервные копии; не переносите работающую игру.'],
 ['Storage location for user builds and service data.','Use an available local drive with free space.','Check space and backups before changing it; do not move a running game.'],'launcher']
};

export {contextHelpTopics} from './contextHelpLabels.js';
export function helpText(topic,lang='en',variant=''){
 const key=canonicalHelpTopic(topic),entry=Object.hasOwn(entries,key)?entries[key]:null;if(!Array.isArray(entry))return null;
 const n=lang==='ru'?0:1,[summary,recommended,details]=entry[n],title=helpLabel(topic,lang),restart=entry[2];
 const normalized=String(variant||'').replace(/[^a-z0-9]/gi,'').toLowerCase();
 const gcVariants={g1:'g1gc',g1gc:'g1gc',zgc:'zgc',generationalzgc:'generationalZgc',zgcgenerational:'generationalZgc',shenandoah:'shenandoah',parallel:'parallelGc',parallelgc:'parallelGc'};
 const specific=key==='gc'&&Object.hasOwn(gcVariants,normalized)&&gcVariants[normalized],selected=specific?entries[specific][n]:null;
 const related={java:['jdk','jre','javaArchitecture'],heap:['nativeMemory'],gameMode:['backgroundTasks'],webview2:['hardwareAcceleration','virtualization','backgroundTasks'],gc:['g1gc','zgc','generationalZgc','shenandoah','parallelGc']}
 const relatedTopics=(related[key]||[]).filter(topic=>topic!==specific).map(topic=>({topic,title:helpLabel(topic,lang),summary:entries[topic][n][0],recommended:entries[topic][n][1],details:entries[topic][n][2]}));
 return {title,summary,recommended,details,restart:key==='gcLogging'&&normalized==='measurement'?'none':restart,selected:selected?{title:helpLabel(specific,lang),summary:selected[0],recommended:selected[1],details:selected[2]}:null,related:relatedTopics};
}
