<div align="center">
  <!-- Логотип из твоей папки icons (проверь точное имя файла, например icon.png или 128x128.png) -->
  <img src="icons/icon.png" alt="Planet Craft Logo" width="110" height="110">
  
  <h1>Planet Craft Launcher</h1>
  
  <p>
    <b>Быстрый, стильный и функциональный лаунчер для Minecraft с интеграцией Modrinth, системой друзей и глубокой кастомизацией.</b>
  </p>

  <!-- Бейджи в фирменном изумрудно-тёмном стиле лаунчера -->
  <p>
    <a href="https://github.com">
      <img src="https://shields.io" alt="Release">
    </a>
    <a href="https://github.com">
      <img src="https://shields.io" alt="Downloads">
    </a>
    <img src="https://shields.io" alt="Tauri">
    <img src="https://shields.io" alt="Vue.js">
    <img src="https://shields.io" alt="Rust">
  </p>

  <p>
    <a href="https://github.com/vansek12/planet-craft/releases"><b>📥 Скачать лаунчер</b></a> •
    <a href="#-возможности">✨ Возможности</a> •
    <a href="#-скриншоты">📸 Скриншоты</a> •
    <a href="#-сборка-из-исходников">🛠️ Сборка</a>
  </p>
</div>

---

## ✨ Возможности

*   📦 **Умные сборки (Modpacks)** — удобное управление версиями игры (Fabric, NeoForge, Quilt и др.) с быстрым запуском прямо с главного экрана.
*   🔍 **Встроенный каталог Modrinth** — поиск и установка модов, модпаков, ресурспаков, датапаков, шейдеров и серверов в один клик прямо в нужную сборку.
*   👥 **Система друзей и профили** — авторизация через **Ely.by**, список друзей с отображением статуса онлайн и быстрым добавлением по нику и тегу.
*   🎨 **Продвинутая кастомизация интерфейса**:
    *   **5 тем оформления:** Тёмная, Светлая, глубокая **OLED**, стильная **Liquid Glass** и Системная.
    *   **Выбор акцентного цвета** под свой вкус.
    *   **Компактный режим** для плотного отображения списков сборок и модов.
*   ⚡ **Производительность и автообновление** — написан на **Rust + Tauri + Vue**, потребляет минимум оперативной памяти и умеет обновляться в один клик.

---

## 📸 Скриншоты

<div align="center">
  <img src="assets/main.png" alt="Главный экран Planet Craft" width="850">
  <p><i>Главный экран: быстрый запуск сборок, популярные моды и панель друзей</i></p>
  <br>

  <img src="assets/mods.png" alt="Поиск контента Modrinth" width="850">
  <p><i>Встроенный поиск по Modrinth с фильтрами по версиям, загрузчикам и категориям</i></p>
  <br>

  <img src="assets/settings.png" alt="Настройки внешнего вида" width="850">
  <p><i>Гибкая настройка тем (OLED, Liquid Glass), акцентных цветов и параметров Java</i></p>
</div>

---

## 📥 Установка

1. Перейдите на страницу **[Releases](https://github.com/vansek12/planet-craft/releases)**.
2. Скачайте актуальный установщик для Windows (`.exe` или `.msi`).
3. Запустите установку — лаунчер готов к работе!

---

## 🛠️ Сборка из исходников

Для самостоятельной сборки потребуются установленные **Node.js** и **Rust**.

```bash
git clone https://github.com
cd planet-craft
npm install
npm run tauri dev

```

---

<div align="center">
  <sub>Сделано с ❤️ для игроков Minecraft • Работает на Tauri, Rust и Vue</sub>
</div>
