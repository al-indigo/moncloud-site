"""Build the static website with Python 3.10+ (standard library only)."""
import argparse
import json
import posixpath
import re
import shutil
import subprocess
from collections import defaultdict
from datetime import date
from html import escape, unescape
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / 'content'
TEMPLATES = ROOT / 'templates'
ALIASES = ('ai', 'cloud', 'compute', 'dc', 'labs', 'secure')
LANGUAGES = ('ru', 'en')
KNOWLEDGE_PAGES = ('articles', 'education', 'repositories')
MONTHS = {
    'ru': 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(),
    'en': 'January February March April May June July August September October November December'.split(),
}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def json_payload(data):
    return json.dumps(data, ensure_ascii=False).replace('<', r'\u003c')


def json_script(data):
    return '<script type="application/ld+json">' + json_payload(data) + '</script>'


def link(label, url, css='rowlink'):
    return f'<a href="{escape(url, quote=True)}" class="{css}">{escape(label)}</a>'


def block(title, body, ident=''):
    attr = f' id="{escape(ident)}"' if ident else ''
    return f'<section class="shell section"{attr}><h2>{escape(title)}</h2>{body}</section>'


def localized(iso, language):
    day = date.fromisoformat(iso)
    return f'{day.day} {MONTHS[language][day.month - 1]} {day.year}'


def last_modified(paths):
    if not (ROOT / '.git').exists() or not shutil.which('git'):
        return ''
    result = subprocess.run(['git', 'log', '-1', '--format=%cs', '--',
                             *(str(path.relative_to(ROOT)) for path in paths)],
                            cwd=ROOT, check=True, capture_output=True, text=True)
    return result.stdout.strip()


def inline(value):
    # Format bold text only in escaped prose, leaving links intact.
    parts = re.split(r'(\[[^\]\n]+\]\([^\s)]+\))', value)
    rendered = []
    for part in parts:
        match = re.fullmatch(r'\[([^\]]+)\]\(([^)]+)\)', part)
        if match:
            rendered.append(link(*match.groups()))
        else:
            rendered.append(re.sub(r'\*\*([^*\n]+)\*\*', r'<strong>\1</strong>', escape(part)))
    return ''.join(rendered)


def markdown(body):
    sections = []
    title = ''
    blocks = []
    for paragraph in re.split(r'\n\s*\n', body.strip()):
        if paragraph.startswith('## '):
            if blocks:
                sections.append((title, ''.join(blocks)))
                blocks.clear()
            title = paragraph[3:].strip()
        elif paragraph.startswith('- '):
            rows = ''.join('<li>' + inline(line[2:]) + '</li>' for line in paragraph.splitlines())
            blocks.append('<ul class="kb-list">' + rows + '</ul>')
        elif paragraph:
            blocks.append('<p>' + inline(paragraph) + '</p>')
    sections.append((title, ''.join(blocks)))
    return ''.join(block(t, b) if t else '<section class="shell section">' + b + '</section>' for t, b in sections)


def read_news(content):
    articles = []
    for path in sorted((content / 'news').glob('*.md')):
        if not re.fullmatch(r'[a-z0-9_-]+', path.stem):
            raise ValueError(f'Invalid URL name: {path}')
        raw = path.read_text(encoding='utf-8-sig')
        header, separator, body = raw.removeprefix('---\n').partition('\n---\n')
        if not separator or not raw.startswith('---\n'):
            raise ValueError(f'Missing metadata delimiters: {path}')
        meta = {}
        for line in header.splitlines():
            key, sep, value = line.partition(': ')
            if not sep or key in meta:
                raise ValueError(f'Invalid metadata in {path}: {line}')
            meta[key] = value.strip()
        required = ['title', 'summary', 'date', 'category']
        if any(not meta.get(key) for key in required):
            raise ValueError(f'Missing required field in {path}: {required}')
        date.fromisoformat(meta['date'])
        articles.append(dict(meta, slug='news/'+path.stem, body=markdown(body) if body.strip() else ''))
    return sorted(articles, key=lambda a: a['date'], reverse=True)


def render_article(article, labels, language, base_url):
    title, summary = article['title'], article['summary']
    kicker = article['category']+' · '+localized(article['date'], language)
    body = (f'<header class="shell pagehead"><p class="kicker">{escape(kicker)}</p>'
            f'<h1>{escape(title)}</h1><p class="lead">{escape(summary)}</p></header>'+article['body'])
    if article.get('documentation_url'):
        body += '<div class="shell section">' + link(labels['documentation'], article['documentation_url'], 'btn') + '</div>'
    body += '<div class="shell section">' + link(labels['all_news'], '@/news/') + '</div>'
    page_url = base_url + '/' + directory(route(article['slug'], language))
    schema = {'@context': 'https://schema.org', '@type': 'NewsArticle',
              'headline': title, 'description': summary, 'inLanguage': language,
              'url': page_url, 'mainEntityOfPage': page_url, 'datePublished': article['date'],
              'publisher': {'@id': base_url + '/#organization'}}
    return title, summary, body + json_script(schema)


def news_url(article):
    return article.get('documentation_url') or '@/' + article['slug'] + '/'


def listings(news, labels, archive, language):
    rows = archive + [dict(article, url=news_url(article),
                          source=labels['documentation'] if article.get('documentation_url') else '')
                      for article in news]
    years = defaultdict(list)
    for item in sorted(rows, key=lambda row: row['date'], reverse=True):
        iso = item['date']
        title = link(item['title'],item['url']) if item['url'] else escape(item['title'])
        press = link(labels['read_press'],item['press_url'],'news-source') if item.get('press_url') else ''
        source = f'<span class="news-source">{escape(item["source"])}</span>' if item.get('source') else ''
        years[iso[:4]].append(f'<li><time datetime="{iso}">{localized(iso, language)}</time>'
                              f'<div>{title}{press}{source}</div></li>')
    archive = ''.join(block(year,'<ul class="news-list">'+''.join(items)+'</ul>','events-'+year)
                      for year,items in years.items())
    archive_nav = ''.join(link(year,'#events-'+year) for year in years)
    featured = next((a for a in news if a['slug'] == labels['featured_slug']), news[0] if news else None)
    hero = ''
    if featured:
        version = re.search(r'mon\.cloud (\d+\.\d+)',featured['title'])
        badge = '<div class="version-art" aria-hidden="true"><i></i><b>v'+version[1]+'</b></div>' if version else ''
        documentation = featured.get('documentation_url')
        label = labels['documentation'] if documentation else featured['category']
        summary = '' if documentation else f'<p>{escape(featured["summary"])}</p>'
        hero = (f'<a class="news-main" href="{escape(news_url(featured), quote=True)}">'
                + badge + '<div class="news-copy">'
                f'<small>{localized(featured["date"], language)} · {escape(label)}</small>'
                f'<h3>{escape(featured["title"])}</h3>{summary}</div></a>')
    others = [a for a in news if a is not featured]
    home_news = ''.join(f'<a href="{escape(news_url(a), quote=True)}"><small>{localized(a["date"], language)} · '
                        f'{escape(labels["documentation"] if a.get("documentation_url") else a["category"])}</small>'
                        f'<h3>{escape(a["title"])}</h3></a>' for a in others[:3])
    return {'featured':hero,'archive_nav':archive_nav,'archive':archive,'home_news':home_news}


def render_stories(stories):
    figures = []
    for index, story in enumerate(stories):
        logo = ''
        if story.get('logo'):
            image = escape(story['logo'], quote=True)
            logo = f'<div class="story-logo"><img src="@/assets/organizations/{image}" alt="" loading="lazy"></div>'
        text = escape(story['text'])
        name = escape(story['organization'])
        context = escape(story['context'])
        body = f'<blockquote>{text}</blockquote>' if story.get('quote') else f'<p>{text}</p>'
        action = link(story['link_label'], story['url'])
        hidden = ' hidden' if index else ''
        figures.append(f'<figure class="practice-story"{hidden}>'
                       f'<div class="story-text">{body}</div><figcaption class="story-credit">'
                       f'{logo}'
                       f'<div class="story-attribution"><strong>{name}</strong><p>{context}</p>{action}</div>'
                       '</figcaption></figure>')
    return '\n'.join(figures)


def page_fragment(path, template, company, dynamic):
    fields = {}
    chunks = re.split(r'^<!-- ([\w-]+) -->[ \t]*\n',path.read_text(encoding='utf-8-sig'),flags=re.M)
    for key, value in zip(chunks[1::2], chunks[2::2]):
        if key in fields:
            raise ValueError(f'Duplicate field {key} in {path}')
        fields[key] = re.sub(r'\[\[(\w+)\]\]',lambda m: company[m[1]],value.strip())
    layout = (TEMPLATES / template).read_text(encoding='utf-8')
    layout = re.sub(r'@@(\w+)@@', lambda m: m[0] if m[1] in ('language_switch', 'page_updated')
                    else dynamic[m[1]], layout)
    body = re.sub(r'\{\{([\w-]+)\}\}',lambda m: escape(fields[m[1]],quote=True),layout)
    return fields.get('page-title', ''), fields.get('seo-description', fields.get('description', '')), body


def localize_demo_catalog(source, translation, path='catalog'):
    """Overlay localized strings while retaining source IDs, files and timings."""
    text_keys = {'title', 'description', 'label', 'videoScope'}

    def entry_key(item):
        if 'id' in item:
            return item['id']
        if 'topics' in item:
            return '+'.join(item['topics'])  # Recipes are identified by their selected topics.
        if 'video' in item:
            return ':'.join(str(item.get(key, '')) for key in ('video', 'start', 'end'))
        return str(item['start'])  # Chapter marker within one video.

    def check_keys(localized, expected, location):
        if not isinstance(localized, dict) or localized.keys() != expected:
            actual = set(localized) if isinstance(localized, dict) else set()
            raise ValueError(f'Translation mismatch at {location}: '
                             f'missing {sorted(expected - actual)}, unexpected {sorted(actual - expected)}')

    def overlay(original, localized, location):
        if isinstance(original, list):
            keys = [entry_key(item) if localized_children(item) else None for item in original]
            expected = {key for key in keys if key is not None}
            if len(expected) != sum(key is not None for key in keys):
                raise ValueError(f'Duplicate catalog entry key at {location}')
            check_keys(localized, expected, location)
            return [overlay(item, localized[key], f'{location}.{key}') if key is not None else item
                    for item, key in zip(original, keys)]
        expected = {key for key, item in original.items()
                    if key in text_keys or localized_children(item)}
        check_keys(localized, expected, location)
        result = original.copy()
        for key, text in localized.items():
            if key in text_keys:
                if not isinstance(text, str) or (original[key] and not text.strip()):
                    raise ValueError(f'Missing text at {location}.{key}')
                result[key] = text
            else:
                result[key] = overlay(original[key], text, f'{location}.{key}')
        return result

    def localized_children(value):
        if isinstance(value, dict):
            return any(key in text_keys or localized_children(item) for key, item in value.items())
        if isinstance(value, list):
            return any(localized_children(item) for item in value)
        return False

    return overlay(source, translation, path)


def load_content(language, base_company, services, demo_markup, demo_catalog, demo_ui, base_url):
    content = CONTENT if language == 'ru' else CONTENT / language
    labels = read_json(content / 'labels.json')
    company = base_company.copy()
    if language != 'ru':
        company.update(read_json(content / 'company.json'))
    for key, draft in read_json(content / 'email-drafts.json').items():
        company[key] = 'mailto:' + company['email'] + '?' + urlencode(draft, quote_via=quote)

    news = read_news(content)
    dynamic = listings(news, labels, read_json(content / 'news-archive.json'), language)
    dynamic['stories'] = render_stories(read_json(content / 'stories.json'))
    dynamic.update({key: escape(labels[key], quote=True) for key in
                    ('all_contacts', 'open_image', 'view_demo')})
    dynamic.update({key: escape(value, quote=True) for key, value in services.items()})
    dynamic.update(demo_markup)
    dynamic.update({'catalog_' + key: escape(value, quote=True) for key, value in demo_ui['labels'].items()})
    dynamic['catalog_media_note_hidden'] = '' if demo_ui['labels']['media_note'] else ' hidden'
    dynamic['demo_fallback'] = '<ul class="kb-list">' + ''.join(
        '<li>' + link(video['title'], services['demo_media_url'] + quote(video['file'])) + '</li>'
        for video in demo_catalog['videos'].values()
    ) + '</ul>'
    demo_form = read_json(content / 'demo-form.json')
    dynamic.update({'request_' + key: escape(value, quote=True)
                    for key, value in demo_form['labels'].items()})
    dynamic['request_messages'] = escape(json_payload(demo_form['messages']), quote=True)
    dynamic['request_contact_hint'] = escape(demo_form['messages']['contactHint'], quote=True)
    dynamic['request_language'] = language
    organization_logos = {
        'ispras': ('ispras.png', 'ispras-en.png'),
        'impulse': ('impulse.png', 'impulse-symbol.svg'),
        'monarch': ('monarch.png', 'monarch-en.svg'),
        'sechenov': ('sechenov.png', 'sechenov-en.png'),
    }
    for organization, variants in organization_logos.items():
        dynamic[organization + '_logo'] = '@/assets/organizations/' + variants[language == 'en']
    dynamic['impulse_home_label'] = '<strong>Impulse LMS</strong>' if language == 'en' else ''
    dynamic['impulse_home_alt'] = '' if language == 'en' else 'Импульс'
    dynamic['compute_pricing'] = escape(json.dumps(read_json(CONTENT / 'compute-pricing.json')), quote=True)
    dynamic['email'] = escape(company['email'], quote=True)
    dynamic['calculator_labels'] = escape(json.dumps(labels['calculator'], ensure_ascii=False), quote=True)
    # Render the sections from the same source fields for the overview and legacy URLs.
    knowledge_sections = (*KNOWLEDGE_PAGES, 'patents')
    knowledge_fragments = {}
    for heading in (2, 3):
        context = dict(dynamic, knowledge_heading=str(heading))
        knowledge_fragments[heading] = {
            name + '_body': page_fragment(content / 'pages' / (name + '.md'),
                                         'knowledge/' + name + '.html', company, context)[2]
            for name in knowledge_sections
        }
    pages = {}
    shared = {}
    knowledge_templates = {name: TEMPLATES / 'knowledge' / (name + '.html') for name in knowledge_sections}
    demo_assets = ROOT / 'static/assets/demo-center'
    catalog_sources = (CONTENT / 'demo-catalog.json',)
    if language != 'ru':
        catalog_sources += (content / 'demo-catalog.json',)
    extra_sources = {
        'home': (content / 'stories.json', content / 'news'),
        'news': (content / 'news-archive.json', content / 'news'),
        'knowledge': (*(content / 'pages' / (name + '.md') for name in knowledge_sections),
                      *knowledge_templates.values()),
        'compute': (CONTENT / 'compute-pricing.json', ROOT / 'static/calculator.js'),
        'demo': (*catalog_sources, CONTENT / 'services.json', content / 'demo-form.json',
                 content / 'demo-ui.json', demo_assets),
        'contacts': (CONTENT / 'company.json', content / 'company.json'),
    }
    extra_sources.update({name: (path,) for name, path in knowledge_templates.items()})
    for path in sorted((content / 'pages').rglob('*.md')):
        name = path.relative_to(content / 'pages').with_suffix('').as_posix()
        context = dict(dynamic, **knowledge_fragments[3 if name == 'knowledge' else 2])
        item = page_fragment(path, name + '.html', company, context)
        if name.startswith('_'):
            shared[name] = item[2]
        else:
            sources = (path, TEMPLATES / (name + '.html'), *extra_sources.get(name, ()))
            pages['' if name == 'home' else name] = (*item, sources)
    for entry in news:
        if entry['slug'] in pages:
            raise ValueError('Duplicate URL ' + entry['slug'])
        item = render_article(entry, labels, language, base_url)
        pages[entry['slug']] = (*item, (content / (entry['slug'] + '.md'),))
    documentation_pages = {article['slug'] for article in news if article.get('documentation_url')}
    return company, labels, pages, shared, documentation_pages


def route(slug, language):
    return '/'.join(part for part in ('' if language == 'ru' else language, slug) if part)


def directory(slug):
    return slug + '/' if slug else ''


def build(out, base_url, demo_request_api=None, hosted=False):
    company = read_json(CONTENT / 'company.json')
    services = read_json(CONTENT / 'services.json')
    seo = read_json(CONTENT / 'seo.json')
    share = seo['share_image']
    if demo_request_api is not None:
        services['demo_request_api'] = demo_request_api
    demo_catalog = read_json(CONTENT / 'demo-catalog.json')
    catalogs = {language: demo_catalog if language == 'ru' else localize_demo_catalog(
        demo_catalog, read_json(CONTENT / language / 'demo-catalog.json'), f'{language}/demo-catalog.json')
        for language in LANGUAGES}
    demo_ui = {language: read_json((CONTENT if language == 'ru' else CONTENT / language) / 'demo-ui.json')
               for language in LANGUAGES}
    demo_static = ROOT / 'static/assets/demo-center'
    sprite_source = demo_static / 'assets/plyr/plyr.svg'
    sprite = sprite_source.read_text(encoding='utf-8').split('<svg', 1)[1]
    captions = {video['captions']: (demo_static / 'media' / video['captions']).read_text(encoding='utf-8')
                for video in demo_catalog['videos'].values() if video.get('captions')}
    demo_markup = {
        'demo_sprite': '<svg hidden aria-hidden="true"' + sprite,
    }
    localized_content = {language: load_content(language, company, services, demo_markup,
                                                 catalogs[language], demo_ui[language], base_url)
                         for language in LANGUAGES}
    shell = (TEMPLATES / 'layout.html').read_text(encoding='utf-8')
    image_preview = '\n' + (TEMPLATES / 'image-preview.html').read_text(encoding='utf-8').rstrip('\n')
    def demo_assets(language):
        return (
            '\n<link rel="stylesheet" href="@/assets/demo-center/assets/plyr/plyr.css">\n'
            '<link rel="stylesheet" href="@/assets/demo-center/demo.css">\n'
            '<script type="application/json" id="demo-catalog-data">'
            + json_payload(catalogs[language]) + '</script>\n'
            '<script type="application/json" id="demo-ui-data">'
            + json_payload({key: demo_ui[language][key] for key in ('messages', 'chapterForms', 'plyr')}) + '</script>\n'
            '<script type="application/json" id="demo-captions-data">'
            + json_payload(captions) + '</script>\n'
            '<script defer src="@/assets/demo-center/assets/plyr/plyr.min.js"></script>\n'
            '<script defer src="@/assets/demo-center/player.js"></script>\n'
            '<script defer src="@/assets/demo-center/app.js"></script>\n'
            '<script defer src="@/assets/demo-center/assets/altcha/altcha.i18n.min.js"></script>\n'
            '<script defer src="@/assets/demo-center/request.js"></script>'
        )
    origin_host = urlsplit(base_url).hostname

    def url(slug, language):
        return base_url + '/' + directory(route(slug, language))

    def page_href(slug, language, folder, for_web=hosted):
        target = directory(route(slug, language))
        if for_web:
            return posixpath.relpath(target or '.', folder or '.') + '/'
        return posixpath.relpath(target + 'index.html', folder or '.')

    org_id = url('', 'ru') + '#organization'
    website_id = url('', 'ru') + '#website'

    def external(match):
        target = urlsplit(unescape(match[2]))
        if target.scheme in ('http', 'https') and target.hostname != origin_host:
            return match[1] + ' target="_blank" rel="noopener noreferrer" aria-describedby="external-link-note">'
        return match[0]

    def render(slug, language, folder):
        company, labels, pages, shared, documentation_pages = localized_content[language]
        title, description, body, sources = pages[slug]
        modified = last_modified(sources)
        updated = (f'<p class="page-updated">{escape(labels["page_updated"])} '
                   f'<time datetime="{modified}">{localized(modified, language)}</time></p>' if modified else '')
        article = slug.startswith('news/')
        parts = slug.split('/')
        parents = [''] + ['/'.join(parts[:i]) for i in range(1, len(parts))]
        if slug in KNOWLEDGE_PAGES:
            parents.append('knowledge')

        crumbs = ''
        if slug:
            names = labels['breadcrumbs']
            schema = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
                {'@type': 'ListItem', 'position': i + 1, 'name': names.get(key, pages[key][0]), 'item': url(key, language)}
                for i, key in enumerate(parents + [slug])]}
            links = [link(names.get(key, pages[key][0]), '@/' + directory(key), '') for key in parents]
            crumbs = (f'<nav class="shell crumb" aria-label="{escape(labels["breadcrumb_label"], quote=True)}">'
                      + '<span aria-hidden="true">/</span>'.join(links) + '</nav>')
        else:
            org = {'@type': 'Organization', '@id': org_id, 'name': seo['site_name'],
                      'alternateName': seo['alternate_name'], 'legalName': company['legal_name'], 'url': url('', 'ru'),
                      'logo': base_url + '/assets/site-icon.png', 'telephone': company['phone'],
                      'email': company['email'], 'taxID': company['inn'], 'address': {'@type': 'PostalAddress',
                      'streetAddress': company['street'], 'addressLocality': company['city'],
                      'postalCode': company['postal_code'], 'addressCountry': 'RU'}}
            website = {'@type': 'WebSite', '@id': website_id, 'name': seo['site_name'],
                       'alternateName': seo['alternate_name'], 'url': url('', 'ru'),
                       'inLanguage': list(LANGUAGES), 'publisher': {'@id': org_id}}
            schema = {'@context': 'https://schema.org', '@graph': [org, website]}
        if slug == 'cloud':
            schema.pop('@context')
            software = {'@type': 'SoftwareApplication', '@id': url('cloud', 'ru') + '#software',
                        'name': 'mon.cloud', 'url': url('cloud', language), 'description': description,
                        'applicationCategory': 'BusinessApplication', 'publisher': {'@id': org_id}}
            schema = {'@context': 'https://schema.org', '@graph': [schema, software]}

        current_section = parts[0]
        if current_section in ALIASES:
            current_section = 'offers'
        elif slug in KNOWLEDGE_PAGES:
            current_section = 'knowledge'

        def current(match):
            section = match[1]
            if section != current_section:
                return ''
            return ' aria-current="page"' if slug == section else ' aria-current="location"'

        other = 'en' if language == 'ru' else 'ru'
        other_pages = localized_content[other][2]
        translated = slug in other_pages
        other_slug = slug if translated else next(key for key in reversed(parents) if key in other_pages)
        switch_href = page_href(other_slug, other, folder)
        switch_label = labels['switch_language'] if translated else labels['switch_section']
        switcher = (f'<a class="language-link" href="{switch_href}" lang="{other}" hreflang="{other}"'
                    f' aria-label="{escape(switch_label, quote=True)}">{other.upper()}</a>')
        header = re.sub(r' data-nav="([a-z]+)"', current, shared['_header']).replace('@@language_switch@@', switcher)

        alternates = ''
        if translated and slug not in documentation_pages and slug not in localized_content[other][4]:
            alternate_urls = {'ru': url(slug, 'ru'), 'en': url(slug, 'en'), 'x-default': url(slug, 'ru')}
            alternates = '\n'.join(f'<link rel="alternate" hreflang="{lang}" href="{escape(href, quote=True)}">'
                                   for lang, href in alternate_urls.items())

        social = seo['homepage_share'][language] if not slug else {}
        share_url = base_url + '/' + social.get('image', share['path'])
        mapping = {'title': escape(title), 'description': escape(description, quote=True),
                   'url': escape(url(slug, language), quote=True), 'schema': json_script(schema), 'nav': header,
                   'site_name': escape(seo['site_name'], quote=True), 'og_type': 'article' if article else 'website',
                   'share_title': escape(social.get('title', title), quote=True),
                   'share_description': escape(social.get('description', description), quote=True),
                   'share_url': escape(share_url, quote=True), 'share_width': str(share['width']),
                   'share_height': str(share['height']),
                   'share_alt': escape(social.get('alt', share['alt'][language]), quote=True),
                   'footer': shared['_footer'].replace('@@page_updated@@', updated),
                   'breadcrumbs': crumbs, 'body': body, 'language': language,
                   'alternates': alternates, 'og_locale': 'ru_RU' if language == 'ru' else 'en_US',
                   'external_note': escape(labels['external_note']),
                   'page_assets': demo_assets(language) if slug == 'demo' else '',
                   'image_preview': (image_preview.replace('@@close_image@@', escape(labels['close_image'], quote=True))
                                     if 'class="demo-image"' in body else ''),
                   'metrika_webvisor': 'false' if slug == 'demo' else 'true',
                   'robots': 'noindex, follow' if slug in documentation_pages else 'index, follow, max-image-preview:large'}
        page = re.sub(r'@@(\w+)@@', lambda match: mapping[match[1]], shell)

        def relative(match):
            path, sep, fragment = match[1].partition('#')
            if not path or path.endswith('/'):
                href = page_href(path.rstrip('/'), language, folder)
            else:
                href = posixpath.relpath(path, folder or '.')
            return '="' + href + sep + fragment + '"'

        page = re.sub(r'="@/([^"]*)"', relative, page)
        return re.sub(r'(<a\b[^>]*\shref="([^"]*)"[^>]*)>', external, page)

    outputs = {}
    sitemap = ET.Element('urlset', xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
    for language, (_, _, pages, _, documentation_pages) in localized_content.items():
        for slug in pages:
            folder = route(slug, language)
            outputs[directory(folder) + 'index.html'] = render(slug, language, folder)
            if slug not in documentation_pages:
                ET.SubElement(ET.SubElement(sitemap, 'url'), 'loc').text = url(slug, language)
    def redirect(filename, target):
        if filename in outputs:
            raise ValueError('Redirect conflicts with generated page: ' + filename)
        canonical = file_target = web_target = target
        if target.startswith('@/'):
            route_path, separator, fragment = target[2:].partition('#')
            slug = route_path.rstrip('/')
            if slug not in localized_content['ru'][2]:
                raise ValueError('Unknown redirect target: ' + target)
            folder = posixpath.dirname(filename)
            canonical = url(slug, 'ru') + separator + fragment
            file_target = page_href(slug, 'ru', folder, for_web=False) + separator + fragment
            web_target = page_href(slug, 'ru', folder, for_web=True) + separator + fragment
        href = escape(web_target if hosted else file_target, quote=True)
        outputs[filename] = (
            '<!doctype html><html lang="ru"><head><meta charset="utf-8">'
            '<title>Страница переехала — mon.core</title>'
            f'<link rel="canonical" href="{escape(canonical, quote=True)}">'
            f'<meta http-equiv="refresh" content="0; url={href}">'
            '<script>const target = new URL(location.protocol === "file:" ? '
            f'{json_payload(file_target)} : {json_payload(web_target)}, location.href);'
            'if (!target.search) target.search = location.search;'
            'if (!target.hash) target.hash = location.hash;'
            'location.replace(target.href);</script></head>'
            f'<body><p><a href="{href}">Перейти на новый адрес</a></p></body></html>\n')

    for source, target in read_json(CONTENT / 'redirects.json').items():
        if not re.fullmatch(r'(?:[\w.-]+/)+', source) or any(part in ('.', '..') for part in source.split('/')):
            raise ValueError('Invalid redirect path: ' + source)
        redirect(source + 'index.html', target)
    for slug in ALIASES:
        if hosted:
            redirect(slug + '.html', '@/' + slug + '/')
        else:
            outputs[slug + '.html'] = render(slug, 'ru', '')
    outputs['sitemap.xml'] = ET.tostring(sitemap, encoding='utf-8', xml_declaration=True).decode()
    outputs['robots.txt'] = 'User-agent: *\nAllow: /\nSitemap: ' + base_url + '/sitemap.xml\n'
    # Remove pages that the previous build generated and whose sources were removed.
    previous = out / 'sitemap.xml'
    if previous.is_file():
        previous_robots = out / 'robots.txt'
        prefix = '/'
        if previous_robots.is_file():
            sitemap_url = re.search(r'^Sitemap: (.+)/sitemap\.xml$', previous_robots.read_text(encoding='utf-8'), re.M)
            if sitemap_url:
                prefix = urlsplit(sitemap_url[1]).path + '/'
        for loc in ET.parse(previous).iterfind('.//{*}loc'):
            path = urlsplit(loc.text).path
            if not path.startswith(prefix):
                continue
            slug = path.removeprefix(prefix).strip('/')
            if slug and re.fullmatch(r'[\w-]+(?:/[\w-]+)*', slug) and directory(slug) + 'index.html' not in outputs:
                (out / slug / 'index.html').unlink(missing_ok=True)
    # Copy the assets without setting filesystem metadata on the output.
    static = ROOT / 'static'
    for source in static.rglob('*'):
        if source.is_file():
            target = out / source.relative_to(static)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
    for filename, content in outputs.items():
        target = out / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding='utf-8', newline='\n')
    page_count = sum(len(content[2]) for content in localized_content.values())
    print(f'{page_count} pages, {len(ALIASES)} offline aliases -> {out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', '--origin', default='https://moncloud.ru',
                        help='Public site URL, including its path when hosted in a subdirectory.')
    parser.add_argument('--output',type=Path,default=ROOT/'dist')
    parser.add_argument('--hosted', action='store_true', help='Use directory URLs and redirect legacy HTML aliases.')
    parser.add_argument('--demo-request-api', metavar='URL',
                        help='Same-origin path or HTTPS base URL for the live-demo request service.')
    args = parser.parse_args()
    base_url = args.base_url.rstrip('/')
    parsed = urlsplit(base_url)
    if parsed.scheme not in ('https', 'http') or not parsed.hostname or parsed.query or parsed.fragment:
        parser.error('Use an absolute HTTP(S) site URL without a query or fragment.')
    if args.demo_request_api is not None:
        demo_api = urlsplit(args.demo_request_api)
        valid_path = re.fullmatch(r'/(?:[\w-]+/)+', demo_api.path)
        same_origin = args.demo_request_api == demo_api.path
        external_https = demo_api.scheme == 'https' and demo_api.hostname and demo_api.username is None
        if not valid_path or demo_api.query or demo_api.fragment or not (same_origin or external_https):
            parser.error('Use a demo API path such as /demo/api/ or an absolute HTTPS base URL.')
    build(args.output.resolve(), base_url, args.demo_request_api, hosted=args.hosted)
