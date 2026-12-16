# Сайт mon.core

Корпоративный сайт собирается из текстовых файлов в статический HTML. Русская версия открывается с корня сайта, английская — из `/en/`. Для сборки нужен Python 3.10 или новее. Сервер может раздавать готовый каталог `dist/` без Python или базы данных.

## Изменить текст

| Что изменить | Файл |
| --- | --- |
| Главная | `content/pages/home.md` |
| Страница mon.cloud | `content/pages/cloud.md` |
| Тексты других направлений | `content/pages/compute.md`, `ai.md`, `dc.md`, `labs.md`, `secure.md` |
| Тексты меню и подвала | `content/pages/_header.md`, `_footer.md` |
| Телефон, почта, реквизиты | `content/company.json` |
| Заготовки писем с сайта | `content/email-drafts.json` |
| Адреса демо и документации | `content/services.json` |
| Темы, сценарии и главы видеодемо | `content/demo-catalog.json` |
| Подписи и сообщения формы запроса демо | `content/demo-form.json`, `content/en/demo-form.json` |
| Истории заказчиков на главной | `content/stories.json` |
| Новости | `content/news/` |
| База знаний и её разделы | `content/pages/knowledge.md`, `education.md`, `articles.md`, `repositories.md` |
| Старые события без отдельной страницы | `content/news-archive.json` |
| Общие подписи подборок и закрепленная новость | `content/labels.json` |

На странице продукта найдите фразу и отредактируйте текст под меткой, например `<!-- heading-1 -->`. Сами метки связывают текст с местом на странице. Поле `description` на странице mon.cloud меняет и вводный абзац, и описание для поисковых систем. Поле `page-title` задает заголовок вкладки. Соответствующие английские тексты находятся в `content/en/` с теми же именами файлов и метками. Реквизиты и контакты общие, локализованные названия и адрес дополняются из `content/en/company.json`.

Ссылки на страницы начинаются с `@/`, например `@/knowledge/#documentation`. Сборка подставляет адрес нужного языка. Ссылки на файлы в `@/assets/` используют общие ресурсы. Для документов используйте ссылки на публичные оригиналы. Внешние веб-ссылки открываются в новой вкладке.

## Добавить новость

Создайте файл в `content/news/`. Имя задает адрес, например `new-release.md` соответствует `/news/new-release/`. Используйте строчные латинские буквы, цифры и дефисы. Для английской версии добавьте файл с тем же именем в `content/en/news/`. После сборки появятся страницы, записи в архиве и ссылки в карте сайта. Последние публикации также попадают на главную. Поле `press_url` добавляет ссылку на CNews в соответствующей строке архива. Если у новости задано поле `documentation_url`, анонс и архив ведут прямо в документацию. По адресу самой новости остаётся страница со ссылкой на документацию.

```markdown
---
title: Заголовок новости
summary: Одно предложение о том, что произошло.
date: 2026-12-03
category: Релиз
---

## Что изменилось

Текст публикации.

- [Документация](https://docs.example.org/)
```

Текст новости поддерживает абзацы, заголовки с `##`, списки с `- ` и ссылки. Пустая строка разделяет блоки.

## Проверить изменения

Из корня проекта выполните `python -B build.py`. Откройте `dist/index.html` или запустите `python -m http.server 8000 --directory dist` и перейдите на `http://localhost:8000/`. В Git хранятся исходные тексты, шаблоны, стили, изображения и готовый сайт. Сохраняйте изменение текста и результат сборки в одном коммите. Предыдущую опубликованную редакцию можно восстановить командой `git revert` для соответствующего коммита, затем снова выпустить сайт.

В `static/` находятся исходные стили, клиентские сценарии и изображения. В `templates/` находится разметка. Карта сайта, метаданные, внутренние ссылки и версии страниц для локального просмотра создаются при сборке. Для публикации на своём домене соберите сайт командой `python -B build.py --hosted --base-url https://example.org`.

Дата в подвале берётся из последнего коммита, затронувшего исходники страницы. У каждой языковой версии своя дата. Для оглавлений и составных страниц учитываются материалы, из которых они собираются. При сборке исходников без истории Git дата скрыта.

## Опубликовать на GitHub Pages

Отправьте ветку `main` на GitHub. В настройках репозитория откройте **Settings → Pages** и выберите **GitHub Actions** в поле **Source**. В разделе **Actions → Deploy to GitHub Pages** нажмите **Run workflow** для первой публикации. Следующие отправки в `main` запускают публикацию автоматически.

GitHub Actions собирает сайт по адресу из настроек Pages, включая путь репозитория. Для локальной проверки такой сборки выполните `python -B build.py --hosted --base-url https://example.org/project/ --output /tmp/site-pages`.

Перед публикацией и в pull request проверяются внутренние ссылки и файлы, якоря, `sitemap.xml`, `robots.txt` и адреса прежнего сайта из `tools/legacy-urls.txt`. Проверка не обращается к внешним сайтам. Для локального запуска после сборки:

```sh
python -B tools/check_site.py /tmp/site-pages --base-url https://example.org/project/
```

При переносе страницы сохраните её старый адрес в `content/redirects.json`, а не удаляйте его из списка проверок.

## Метаданные для поиска

Заголовки редактируются в полях `page-title`, а описание для поиска задаётся в `seo-description` или берётся из `description`. Для пересылки главной используются отдельные заголовки, описания и обложки для русского и английского в `homepage_share` файла `content/seo.json`. Остальные страницы берут заголовок и описание из метаданных страницы, а обложку из `share_image`. Файлы обложек лежат в `static/assets/`, текущий формат — JPEG 1200 × 630. Для замены обложки задайте новое имя файла, чтобы снизить вероятность повторного использования старого изображения из кеша.

Сборка с `--hosted` использует адреса разделов без `index.html`. Старые адреса перечислены в `content/redirects.json`. Сборка включает страницы с перенаправлениями для статического хостинга. Если вам доступна конфигурация веб-сервера, для этих же адресов можно использовать постоянные HTTP-перенаправления.

После выкладки можно отправить опубликованный `sitemap.xml` в Google Search Console и Яндекс Вебмастер. При публикации в подкаталоге отправьте полный адрес карты сайта, включая путь репозитория.

## Демо-центр

Кнопки «Демо» ведут в каталог на `/demo/` или `/en/demo/`. Для предварительного просмотра откройте `dist/demo/index.html` напрямую или через `python -m http.server 8000 --directory dist`. Каталог, готовые сценарии и точки перехода по главам редактируются в `content/demo-catalog.json`. MP4 загружаются с адреса `demo_media_url` в `content/services.json`, а дорожки WebVTT лежат в `static/assets/demo-center/media/`. При смене хостинга видео сохраните поддержку HTTP Range для перемотки. Плеер Plyr и виджет ALTCHA хранятся в `static/assets/demo-center/assets/` вместе с лицензиями.

Форма записи встроена в каталог и отправляет заявки на `demo_request_api` из `content/services.json`. Отправка доступна на HTTPS или при локальном тестировании через HTTP на `localhost` с запущенным API.

### GitHub Pages

Настройте CORS в публичном reverse proxy API. Если сайт доступен с нескольких адресов, перечислите разрешённые origin в `map` и возвращайте один заголовок `Access-Control-Allow-Origin` со значением для текущего запроса. Уберите другие правила, которые добавляют этот заголовок к тем же ответам. В примере `api.example.test` принимает полные пути `/demo/api/…`. Замените адреса сайта на адреса вашей публикации без завершающей косой черты.

```nginx
# В контексте http
map $http_origin $demo_cors_origin {
    default "";
    "https://example.org" $http_origin;
    "https://account.github.io" $http_origin;
}

# В существующем HTTPS-блоке server для API
location = /demo/api/challenge {
    proxy_hide_header Access-Control-Allow-Origin;
    add_header Access-Control-Allow-Origin $demo_cors_origin always;
    add_header Vary Origin always;
    proxy_pass http://api.example.test;
}

location = /demo/api/requests {
    proxy_hide_header Access-Control-Allow-Origin;
    add_header Access-Control-Allow-Origin $demo_cors_origin always;
    add_header Vary Origin always;
    add_header Access-Control-Allow-Methods POST always;
    add_header Access-Control-Allow-Headers Content-Type always;
    if ($request_method = OPTIONS) { return 204; }
    client_max_body_size 24k;
    proxy_pass http://api.example.test;
}
```

### API на том же домене

Если основной сайт и API доступны через один Nginx, соберите сайт командой `python -B build.py --demo-request-api /demo/api/`. Для прямого подключения проксируйте два HTTPS-маршрута на адрес и порт сервиса заявок. В примере указаны условные значения.

```nginx
location = /demo/api/challenge {
    proxy_pass http://api.example.test:8080/challenge;
}

location = /demo/api/requests {
    client_max_body_size 24k;
    proxy_pass http://api.example.test:8080/requests;
}
```

## Размещение на основном домене

Опубликуйте содержимое `dist/` на основном домене. Код счётчика Яндекс Метрики находится в `templates/layout.html`.

При использовании Nginx добавьте в конфигурацию основного сайта постоянные перенаправления:

```nginx
location = /projects/moncloud { return 301 /cloud/$is_args$args; }
location = /projects/moncloud/ { return 301 /cloud/$is_args$args; }
location = /projects/moncloud/index.html { return 301 /cloud/$is_args$args; }
```

Для Apache сборка включает `projects/moncloud/.htaccess` (требуются mod_alias и разрешение FileInfo). В статическом режиме по старому пути открывается HTML с переходом на страницу платформы. После размещения проверьте HTTP-статус старого адреса и воспроизведение роликов с телефона.

Ставки, варианты ВМ и категории услуг хранятся в `content/compute-pricing.json`. Позиции `hour` рассчитываются по часам, `month` пересчитываются пропорционально выбранному периоду по `hoursPerMonth`, а `usage` умножаются на указанный объём за период. Наличие ресурсов и итоговые условия уточняются при подготовке коммерческого предложения.
