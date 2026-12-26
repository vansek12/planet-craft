<p align="center"><img src="docs/media/mark.webp" width="56" alt=""></p>
<h1 align="center">Planet Craft</h1>
<p align="center">Лаунчер Minecraft: Java Edition для Windows.<br>Соберите свой набор модов, пригласите друзей и запускайте сборку из одной библиотеки.</p>

<p align="center">
  <strong><a href="https://github.com/vansek12/planet-craft/releases/latest">Скачать для Windows x64</a></strong> ·
  <a href="https://vansek12.github.io/planet-craft/">Сайт</a> ·
  <a href="https://vansek12.github.io/planet-craft/#faq">FAQ</a> ·
  <a href="#english">English</a>
</p>

[![Главное окно Planet Craft: поиск, выбранная сборка и кнопка запуска](docs/media/website/launcher-home.webp)](docs/media/website/launcher-home.webp)

## Первый запуск

1. Откройте [последний стабильный релиз](https://github.com/vansek12/planet-craft/releases/latest). В разделе **Assets** скачайте **один** установщик: `…x64-setup.exe` или `…x64_en-US.msi`. Файлы `.sig` и `latest.json` для ручной установки не нужны.
2. Установите Planet Craft. В библиотеке создайте сборку, выберите версию Minecraft и загрузчик. Уже есть модпак Modrinth? Импортируйте его из файла `.mrpack`.
3. Откройте каталог, найдите мод для своей версии и установите его в нужную сборку. Вернитесь в библиотеку и нажмите **Играть**.

## Библиотека и каталог

| Когда хочется… | Что сделать в Planet Craft |
| --- | --- |
| Оставить ванильную игру и отдельно попробовать моды | Создайте несколько сборок. Для каждой можно выбрать версию Minecraft и загрузчик: Fabric, Quilt, Forge или NeoForge. |
| Найти подходящий мод | Ищите в каталоге Modrinth по версии игры и загрузчику. Здесь же доступны модпаки, ресурспаки и шейдеры. |
| Сохранить мир перед экспериментом | Создайте резервную копию мира. Саму сборку можно отдельно экспортировать в формате `.mrpack`. |
| Вернуться к сборке с клавиатуры | По умолчанию <kbd>Ctrl</kbd>+<kbd>K</kbd> открывает поиск и команды, <kbd>Ctrl</kbd>+<kbd>B</kbd> — библиотеку, <kbd>Ctrl</kbd>+<kbd>N</kbd> — создание сборки. Горячие клавиши можно изменить. |

<p>
  <a href="docs/media/website/launcher-library.webp"><img src="docs/media/website/launcher-library-small.webp" width="48%" alt="Библиотека: версия Minecraft, загрузчик и параметры выбранной сборки"></a>
  <a href="docs/media/website/launcher-mods.webp"><img src="docs/media/website/launcher-mods-small.webp" width="48%" alt="Каталог Modrinth с кнопками добавления модов в сборку"></a>
</p>

## Совместная сборка

Вместо того чтобы после каждого обновления пересылать друзьям архив, владелец публикует общую сборку и отправляет приглашение. Участник может получить изменения, а назначенный владельцем соавтор — опубликовать свои. Для участия войдите в аккаунт Planet Craft в разделе «Друзья».

Синхронизируются файлы **модов, ресурспаков и шейдеров**. Миры и личные настройки игры не передаются. Это обмен составом сборки, а не хостинг игрового сервера.

## Документация и обратная связь

- [Системные требования](https://vansek12.github.io/planet-craft/#requirements) · [Частые вопросы](https://vansek12.github.io/planet-craft/#faq) · [Демонстрация тем](https://vansek12.github.io/planet-craft/#themes).
- [История версий и файлы для скачивания](https://github.com/vansek12/planet-craft/releases).
- [Электронная почта проекта](https://vansek12.github.io/planet-craft/#project-contact) для прямой связи без Telegram и GitHub.
- [Сообщить об ошибке](https://github.com/vansek12/planet-craft/issues): укажите версии лаунчера и Minecraft, загрузчик и шаги для повторения. Не прикладывайте токены, пароли и личные данные.

[![Скачивания установщиков Windows](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fvansek12%2Fplanet-craft%2Fmain%2Fassets%2Finstaller-downloads.json&style=flat-square&color=454545&labelColor=242424)](assets/installer-downloads.json)

<sub>Последний сохранённый подсчёт загрузок файлов .exe и .msi из релизов. Повторные скачивания учитываются; это не число игроков.</sub>

<details>
<summary>Для разработчиков</summary>

[Интерфейс](frontend/) написан на Vue 3, [нативная часть](src/) — на Rust с Tauri 2. Чтобы отдельно собрать интерфейс, выполните команды в корне репозитория:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
```

Эти команды собирают веб-интерфейс, а не установщик Windows. Готовые установщики публикуются в [GitHub Releases](https://github.com/vansek12/planet-craft/releases/latest).

</details>

## English

**Planet Craft** is a Windows launcher for Minecraft: Java Edition. Keep vanilla and modded instances side by side, find compatible content on Modrinth, and share a pack with friends without sending another archive after each change.

1. Open the [latest stable release](https://github.com/vansek12/planet-craft/releases/latest). Under **Assets**, download either the x64 `.exe` installer or the `.msi`, not both.
2. Create an instance with your preferred game version and loader, or import a Modrinth `.mrpack`. Search for mods by Minecraft version and loader, then launch the instance from your library.
3. To collaborate, sign in to Planet Craft under **Friends** and invite a friend to the pack. The owner chooses who can publish updates. Only mods, resource packs and shaders are shared; saves and personal settings stay local.

[English website](https://vansek12.github.io/planet-craft/en/) · [System requirements](https://vansek12.github.io/planet-craft/en/#requirements) · [FAQ](https://vansek12.github.io/planet-craft/en/#faq) · [Release history](https://github.com/vansek12/planet-craft/releases)

[Project email](https://vansek12.github.io/planet-craft/en/#project-contact) for direct contact without Telegram or GitHub.

Planet Craft is an independent project. It is not affiliated with Mojang Studios or Microsoft.
