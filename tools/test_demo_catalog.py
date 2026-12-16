import copy
import unittest

from build import CONTENT, localize_demo_catalog, read_json


class DemoCatalogTranslationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = read_json(CONTENT / 'demo-catalog.json')
        cls.overlay = read_json(CONTENT / 'en/demo-catalog.json')

    def test_translation_preserves_media_and_navigation_metadata(self):
        text_keys = {'title', 'description', 'label', 'videoScope'}

        def check(source, localized):
            if isinstance(source, list):
                self.assertEqual(len(source), len(localized))
                for item, translated in zip(source, localized):
                    check(item, translated)
            elif isinstance(source, dict):
                self.assertEqual(source.keys(), localized.keys())
                for key, item in source.items():
                    if key not in text_keys:
                        check(item, localized[key])
                    else:
                        self.assertNotRegex(localized[key], r'[А-Яа-яЁё]')
            else:
                self.assertEqual(source, localized)

        localized = localize_demo_catalog(self.source, self.overlay)
        check(self.source, localized)
        self.assertNotEqual(self.source['videos']['bgp-failover']['title'],
                            localized['videos']['bgp-failover']['title'])

    def test_missing_chapter_translation_fails(self):
        malformed = copy.deepcopy(self.overlay)
        del malformed['videos']['bgp-failover']['chapters']['0']
        with self.assertRaisesRegex(ValueError, r'videos.bgp-failover.chapters'):
            localize_demo_catalog(self.source, malformed)

    def test_reordering_topics_does_not_reassign_translations(self):
        reordered = copy.deepcopy(self.source)
        section = next(item for item in reordered['sections'] if len(item['items']) > 1)
        section['items'].reverse()
        localized = localize_demo_catalog(reordered, self.overlay)
        translated = next(item for item in localized['sections'] if item['id'] == section['id'])
        self.assertEqual([item['id'] for item in section['items']], [item['id'] for item in translated['items']])
        for item in translated['items']:
            self.assertEqual(item['title'], self.overlay['sections'][section['id']]['items'][item['id']]['title'])

    def test_translator_cannot_override_media_metadata(self):
        malformed = copy.deepcopy(self.overlay)
        malformed['videos']['bgp-failover']['file'] = 'replacement.mp4'
        with self.assertRaisesRegex(ValueError, r'videos.bgp-failover'):
            localize_demo_catalog(self.source, malformed)
