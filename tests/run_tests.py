"""
Deterministic, zero-flakiness verification suite for the English Learning Web App.
Run from project root:
    python tests/run_tests.py
"""

import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
JS_DIR = ROOT / "js"
CSS_DIR = ROOT / "css"
INDEX_HTML = ROOT / "index.html"


def strip_css_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


class TestDataIntegrity(unittest.TestCase):
    def test_levels_manifest(self):
        levels = json.loads((DATA_DIR / "levels.json").read_text(encoding="utf-8"))
        self.assertEqual(len(levels), 9)
        self.assertTrue(all(lvl.get("enabled") is True for lvl in levels))
        ids = [lvl["id"] for lvl in levels]
        self.assertEqual(
            ids,
            [
                "starter", "elementary", "junior", "senior", "college",
                "travel", "business", "academic", "mastery",
            ],
        )
        groups = {lvl["group"] for lvl in levels}
        self.assertEqual(groups, {"academic", "practical"})

    def test_vocabulary_banks(self):
        levels = json.loads((DATA_DIR / "levels.json").read_text(encoding="utf-8"))
        required = ["id", "unit", "word", "phonetic", "pos", "meaning", "example", "exampleZh", "cefr"]
        valid_cefr = {"A1", "A2", "B1", "B2", "C1", "C2"}

        global_ids = set()
        global_words = set()
        global_meanings = set()
        total_words = 0
        total_units = 0
        rich_entries = 0

        expected_words_per_group = {"academic": 150, "practical": 60}
        expected_units_per_group = {"academic": 15, "practical": 6}

        for lvl in levels:
            data_file = (ROOT / lvl["dataFile"]).resolve()
            self.assertTrue(data_file.exists(), f"Missing {lvl['dataFile']}")
            data = json.loads(data_file.read_text(encoding="utf-8"))
            self.assertEqual(data.get("level"), lvl["id"])

            exp_words = expected_words_per_group[lvl["group"]]
            exp_units = expected_units_per_group[lvl["group"]]
            words = data.get("words", [])
            self.assertEqual(len(words), exp_words, f"Expected {exp_words} words in {lvl['id']}")

            ids, wset, mset, unit_counts = set(), set(), set(), {}
            for w in words:
                for field in required:
                    self.assertTrue(str(w.get(field, "")).strip(), f"Empty '{field}' in {w}")
                self.assertIn(w["cefr"], valid_cefr, f"Invalid CEFR in {w['id']}")
                self.assertTrue(
                    w["phonetic"].startswith("/") and w["phonetic"].endswith("/"),
                    f"Malformed phonetic in {w['id']}: {w['phonetic']}",
                )
                self.assertNotIn(w["id"], global_ids, f"Global duplicate id: {w['id']}")
                self.assertNotIn(
                    w["word"].lower(),
                    global_words,
                    f"Global duplicate English word across levels: {w['word']} ({w['id']})",
                )
                self.assertNotIn(
                    w["meaning"],
                    global_meanings,
                    f"Global duplicate Chinese meaning across levels: {w['meaning']} ({w['id']})",
                )
                global_ids.add(w["id"])
                global_words.add(w["word"].lower())
                global_meanings.add(w["meaning"])
                ids.add(w["id"])
                wset.add(w["word"].lower())
                mset.add(w["meaning"])
                unit_counts[w["unit"]] = unit_counts.get(w["unit"], 0) + 1

                # Every example must contain the exact whole word for fill-in-the-blank
                pattern = r"\b" + re.escape(w["word"]) + r"\b"
                self.assertIsNotNone(
                    re.search(pattern, w["example"], re.IGNORECASE),
                    f"Word '{w['word']}' missing as whole word in example: {w['example']}",
                )

                if w.get("definitionEn"):
                    self.assertTrue(w.get("syllables"), f"Rich word {w['id']} missing syllables")
                    reconstructed = (
                        w["syllables"].replace("·", "").replace(" ", "").replace("-", "").lower()
                    )
                    expected_clean = w["word"].replace(" ", "").replace("-", "").lower()
                    self.assertEqual(
                        reconstructed,
                        expected_clean,
                        f"Syllables '{w['syllables']}' do not spell '{w['word']}' in {w['id']}",
                    )
                    self.assertTrue(w.get("phoneticUk"), f"Rich word {w['id']} missing phoneticUk")
                    self.assertTrue(
                        w["phoneticUk"].startswith("/") and w["phoneticUk"].endswith("/"),
                        f"Malformed phoneticUk in {w['id']}: {w['phoneticUk']}",
                    )
                    self.assertTrue(w.get("etymology"), f"Rich word {w['id']} missing etymology")
                    self.assertIsInstance(w.get("collocations", []), list)
                    self.assertIsInstance(w.get("synonyms", []), list)
                    rich_entries += 1

            self.assertEqual(len(ids), exp_words)
            self.assertEqual(len(wset), exp_words, f"Duplicate English word in {lvl['id']}")
            self.assertEqual(len(mset), exp_words, f"Duplicate Chinese meaning in {lvl['id']}")
            self.assertEqual(len(unit_counts), exp_units, f"Expected {exp_units} units in {lvl['id']}")
            self.assertTrue(all(cnt == 10 for cnt in unit_counts.values()), f"Unit size mismatch: {unit_counts}")

            total_words += len(words)
            total_units += len(unit_counts)

        self.assertEqual(total_words, 990)
        self.assertEqual(total_units, 99)
        self.assertEqual(rich_entries, 990)

    def test_grammar_curriculum(self):
        grammar = json.loads((DATA_DIR / "grammar.json").read_text(encoding="utf-8"))
        lessons = grammar.get("lessons", [])
        self.assertEqual(len(lessons), 16)

        tiers = {}
        seen_ids = set()
        for ls in lessons:
            self.assertNotIn(ls["id"], seen_ids)
            seen_ids.add(ls["id"])
            tiers[ls["tier"]] = tiers.get(ls["tier"], 0) + 1
            self.assertTrue(ls["title"] and ls["summary"])
            self.assertGreaterEqual(len(ls["explanation"]), 2)
            self.assertGreaterEqual(len(ls["formulas"]), 2)
            self.assertGreaterEqual(len(ls["examples"]), 2)
            self.assertGreaterEqual(len(ls["commonMistakes"]), 1)
            self.assertGreaterEqual(len(ls["quiz"]), 2)
            for q in ls["quiz"]:
                self.assertEqual(len(q["options"]), 4)
                self.assertEqual(len(set(q["options"])), 4, f"Duplicate options in {ls['id']}")
                self.assertGreaterEqual(q["answerIndex"], 0)
                self.assertLess(q["answerIndex"], len(q["options"]))
                self.assertTrue(q["question"] and q["explanation"])

        self.assertEqual(tiers, {"入門": 4, "基礎": 4, "中級": 4, "進階": 4})


class TestCodeHygieneAndDeadCode(unittest.TestCase):
    def setUp(self):
        self.js_files = sorted(JS_DIR.rglob("*.js"))
        self.css_files = sorted(CSS_DIR.rglob("*.css"))
        self.html = INDEX_HTML.read_text(encoding="utf-8")

    def test_imports_exports_and_zero_unused_exports(self):
        export_decl_re = re.compile(r"export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)")
        export_list_re = re.compile(r"export\s*\{([^}]+)\}")
        import_re = re.compile(r"""import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]""")

        exports_by_file = {}
        imported_pairs = set()

        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            syms = set(export_decl_re.findall(text))
            for blk in export_list_re.findall(text):
                for item in blk.split(","):
                    sym = item.strip().split(" as ")[-1].strip()
                    if sym:
                        syms.add(sym)
            exports_by_file[jf.resolve()] = syms

        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            for names_str, rel in import_re.findall(text):
                target = (jf.parent / rel).resolve()
                self.assertTrue(target.exists(), f"Broken import '{rel}' in {jf.relative_to(ROOT)}")
                for item in names_str.split(","):
                    sym = item.strip().split(" as ")[0].strip()
                    if sym:
                        self.assertIn(
                            sym,
                            exports_by_file.get(target, set()),
                            f"Symbol '{sym}' imported in {jf.relative_to(ROOT)} not exported by {target.relative_to(ROOT)}",
                        )
                        imported_pairs.add((target, sym))

        unused = []
        for jf, syms in exports_by_file.items():
            for sym in sorted(syms):
                if (jf, sym) not in imported_pairs:
                    unused.append(f"{jf.relative_to(ROOT)} -> {sym}")

        self.assertEqual(unused, [], f"Unused exports found: {unused}")

    def test_zero_duplicated_top_level_functions(self):
        fn_re = re.compile(r"(?:^|\n)(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(")
        defs = {}
        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            for name in fn_re.findall(text):
                defs.setdefault(name, []).append(str(jf.relative_to(ROOT)))

        dups = {k: v for k, v in defs.items() if len(v) > 1}
        self.assertEqual(dups, {}, f"Duplicated top-level functions: {dups}")

    def test_zero_unused_internal_functions_and_write_only_state(self):
        internal_fn_re = re.compile(r"(?<!export )(?<!export async )\bfunction\s+([A-Za-z0-9_$]+)\s*\(")
        local_state_re = re.compile(r"const\s+localState\s*=\s*\{(.*?)\n\s*\};", re.S)
        state_key_re = re.compile(r"^\s*([a-zA-Z0-9_$]+)\s*:", re.M)

        unused_fns = []
        write_only_keys = []

        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            code_only = re.sub(r"//.*", "", re.sub(r"/\*.*?\*/", "", text, flags=re.S))

            for fn_name in internal_fn_re.findall(code_only):
                refs = len(re.findall(rf"\b{re.escape(fn_name)}\b", code_only))
                if refs < 2:
                    unused_fns.append(f"{jf.relative_to(ROOT)} -> {fn_name}")

            m = local_state_re.search(code_only)
            if m:
                body = m.group(1)
                for key in state_key_re.findall(body):
                    total_refs = len(re.findall(rf"\blocalState\.{re.escape(key)}\b", code_only))
                    writes = len(re.findall(rf"\blocalState\.{re.escape(key)}\s*(?:=(?!=)|\+=|-=)", code_only))
                    if total_refs == 0 or total_refs <= writes:
                        write_only_keys.append(f"{jf.relative_to(ROOT)} -> localState.{key} (reads={total_refs - writes}, writes={writes})")

        self.assertEqual(unused_fns, [], f"Unused internal functions: {unused_fns}")
        self.assertEqual(write_only_keys, [], f"Write-only localState keys: {write_only_keys}")

    def test_zero_cross_view_imports(self):
        view_files = sorted((JS_DIR / "views").glob("*.js"))
        sibling_import_re = re.compile(r"""from\s+['"]\.\/[^'"]+['"]""")
        for vf in view_files:
            text = vf.read_text(encoding="utf-8")
            matches = sibling_import_re.findall(text)
            self.assertEqual(matches, [], f"Cross-view import in {vf.relative_to(ROOT)}: {matches}")

    def test_css_integrity_variables_and_dead_classes(self):
        all_css = ""
        defined_vars = set()
        used_vars = set()

        for cf in self.css_files:
            raw = strip_css_comments(cf.read_text(encoding="utf-8"))
            self.assertEqual(raw.count("{"), raw.count("}"), f"Unbalanced braces in {cf.name}")
            all_css += "\n" + raw
            # Strictly match CSS custom property declarations inside blocks (not BEM modifiers like --ghost:hover)
            for block in re.findall(r"\{([^{}]*)\}", raw):
                defined_vars.update(re.findall(r"(?:^|[;\s])(--[a-zA-Z0-9_-]+)\s*:", block))
            used_vars.update(re.findall(r"var\(\s*(--[a-zA-Z0-9_-]+)", raw))

        undefined_vars = sorted(used_vars - defined_vars)
        self.assertEqual(undefined_vars, [], f"Undefined CSS variables: {undefined_vars}")

        unused_vars = sorted(defined_vars - used_vars)
        self.assertEqual(unused_vars, [], f"Unused CSS variables: {unused_vars}")

        # Ensure zero duplicate top-level selector blocks across css/*.css
        top_level_selectors = {}
        for cf in self.css_files:
            raw = strip_css_comments(cf.read_text(encoding="utf-8"))
            depth = 0
            buf = []
            for ch in raw:
                if ch == "{":
                    if depth == 0:
                        sel = re.sub(r"\s+", " ", "".join(buf)).strip()
                        if sel and not sel.startswith("@"):
                            top_level_selectors.setdefault(sel, []).append(cf.name)
                    buf = []
                    depth += 1
                elif ch == "}":
                    depth = max(0, depth - 1)
                    buf = []
                elif depth == 0:
                    buf.append(ch)
        dup_selectors = {k: v for k, v in top_level_selectors.items() if len(v) > 1}
        self.assertEqual(dup_selectors, {}, f"Duplicate top-level CSS selectors: {dup_selectors}")

        all_code = self.html + "\n" + "\n".join(jf.read_text(encoding="utf-8") for jf in self.js_files)
        # Extract selectors before '{'
        selector_chunks = re.findall(r"([^{}]+)\{", all_css)
        css_classes = set()
        for chunk in selector_chunks:
            if "@" in chunk:
                continue
            css_classes.update(re.findall(r"\.([a-zA-Z][a-zA-Z0-9_-]*)", chunk))

        unused_classes = sorted(
            cls for cls in css_classes
            if not cls.startswith("cefr-badge--") and cls not in all_code
        )
        self.assertEqual(unused_classes, [], f"Unused CSS classes: {unused_classes}")

    def test_html_dom_ids_and_assets(self):
        for attr in re.findall(r"""(?:href|src)="(\./[^"]+)"(?=[ />])""", self.html):
            self.assertTrue((ROOT / attr).resolve().exists(), f"Missing asset referenced in index.html: {attr}")

        app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
        for dom_id in re.findall(r"""getElementById\(\s*['"]([^'"]+)['"]\s*\)""", app_js):
            self.assertIn(f'id="{dom_id}"', self.html, f"Missing DOM id #{dom_id} in index.html")

    def test_zero_debug_artifacts(self):
        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            for forbidden in ("console.log", "debugger", "TODO", "FIXME"):
                self.assertNotIn(forbidden, text, f"Found '{forbidden}' in {jf.relative_to(ROOT)}")

    def test_window_keydown_listeners_have_matching_cleanup(self):
        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            adds = len(re.findall(r"window\.addEventListener\(\s*['\"]keydown['\"]", text))
            removes = len(re.findall(r"window\.removeEventListener\(\s*['\"]keydown['\"]", text))
            self.assertEqual(
                adds,
                removes,
                f"Mismatched window keydown add/remove ({adds} vs {removes}) in {jf.relative_to(ROOT)}",
            )

    def test_aria_tablist_requires_tab_children(self):
        for jf in self.js_files:
            text = jf.read_text(encoding="utf-8")
            if 'role="tablist"' in text:
                self.assertIn(
                    'role="tab"',
                    text,
                    f"Invalid ARIA role='tablist' without role='tab' in {jf.relative_to(ROOT)}",
                )
                self.assertIn(
                    "aria-selected=",
                    text,
                    f"Missing aria-selected on role='tab' in {jf.relative_to(ROOT)}",
                )

    def test_js_delimiter_and_template_balance(self):
        regex_prev_tokens = {"(", ",", "=", ":", "[", "!", "&", "|", "?", "{", ";", "return"}
        pairs = {"(": ")", "[": "]", "{": "}"}

        for jf in self.js_files:
            src = jf.read_text(encoding="utf-8")
            stack = []
            i, n = 0, len(src)
            prev_sig = ";"

            while i < n:
                ch = src[i]
                nxt = src[i + 1] if i + 1 < n else ""

                # Inside template literal text mode (must precede '//' and '/*' checks for URLs like `https://...`)
                if stack and stack[-1] == "`":
                    if ch == "\\":
                        i += 2
                        continue
                    if ch == "$" and nxt == "{":
                        stack.append("${")
                        prev_sig = "{"
                        i += 2
                        continue
                    if ch == "`":
                        stack.pop()
                        prev_sig = "`"
                        i += 1
                        continue
                    i += 1
                    continue

                # Line comment
                if ch == "/" and nxt == "/":
                    nl = src.find("\n", i + 2)
                    i = n if nl == -1 else nl + 1
                    continue

                # Block comment
                if ch == "/" and nxt == "*":
                    end = src.find("*/", i + 2)
                    self.assertNotEqual(end, -1, f"Unclosed block comment in {jf.name}")
                    i = end + 2
                    continue

                # Single or double quoted string
                if ch in ("'", '"'):
                    quote = ch
                    i += 1
                    while i < n and src[i] != quote:
                        self.assertNotEqual(src[i], "\n", f"Unclosed string in {jf.name}")
                        i += 2 if src[i] == "\\" else 1
                    self.assertLess(i, n, f"Unclosed string at EOF in {jf.name}")
                    prev_sig = quote
                    i += 1
                    continue

                # Template literal start
                if ch == "`":
                    stack.append("`")
                    i += 1
                    continue

                # Regex literal
                if ch == "/" and prev_sig in regex_prev_tokens:
                    i += 1
                    in_class = False
                    while i < n:
                        c = src[i]
                        if c == "\\":
                            i += 2
                            continue
                        if c == "[":
                            in_class = True
                        elif c == "]":
                            in_class = False
                        elif c == "/" and not in_class:
                            break
                        i += 1
                    self.assertLess(i, n, f"Unclosed regex literal in {jf.name}")
                    i += 1
                    while i < n and src[i].isalpha():
                        i += 1
                    prev_sig = "/re/"
                    continue

                if ch in pairs:
                    stack.append(ch)
                    prev_sig = ch
                elif ch in (")", "]", "}"):
                    self.assertTrue(stack, f"Unexpected '{ch}' in {jf.name}")
                    top = stack.pop()
                    if top == "${":
                        self.assertEqual(ch, "}", f"Mismatched template '${{' in {jf.name}")
                    else:
                        self.assertEqual(pairs.get(top), ch, f"Mismatched '{top}' vs '{ch}' in {jf.name}")
                        prev_sig = ch
                elif not ch.isspace():
                    if ch.isalnum() or ch in ("_", "$"):
                        j = i
                        while j < n and (src[j].isalnum() or src[j] in ("_", "$")):
                            j += 1
                        prev_sig = src[i:j]
                        i = j
                        continue
                    prev_sig = ch

                i += 1

            self.assertEqual(stack, [], f"Unclosed delimiters {stack} in {jf.name}")


class TestCriticalRegressions(unittest.TestCase):
    def test_speech_race_condition_guard(self):
        speech_js = (JS_DIR / "speech.js").read_text(encoding="utf-8")
        self.assertIn("playbackToken", speech_js)
        self.assertGreaterEqual(speech_js.count("token !== playbackToken"), 5)
        self.assertIn("activeUtterance", speech_js)

    def test_modal_silent_close_support(self):
        modal_js = (JS_DIR / "views/wordDetailModal.js").read_text(encoding="utf-8")
        app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertIn("closeWordDetailModal({ silent = false } = {})", modal_js)
        self.assertIn("closeWordDetailModal({ silent: true })", app_js)

    def test_dark_mode_and_referrer_meta(self):
        html = INDEX_HTML.read_text(encoding="utf-8")
        self.assertIn('data-theme="dark"', html)
        self.assertIn('name="referrer" content="no-referrer"', html)

    def test_level_hub_engine_switch_is_non_destructive(self):
        hub_js = (JS_DIR / "views/levelHubView.js").read_text(encoding="utf-8")
        # Ensure renderLevelHubView is only defined once and not recursively called inside itself
        self.assertEqual(hub_js.count("renderLevelHubView("), 1)

    def test_all_practice_views_support_live_rate_refresh(self):
        for view_name in (
            "levelHubView.js",
            "flashcardView.js",
            "quizView.js",
            "mistakeView.js",
            "gamesView.js",
            "srsView.js",
        ):
            text = (JS_DIR / "views" / view_name).read_text(encoding="utf-8")
            self.assertIn("refreshRateUI()", text, f"{view_name} missing refreshRateUI()")
            self.assertIn("data-rate-text", text, f"{view_name} missing [data-rate-text] target")

        app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("if (state.route === 'level') {\n      renderCurrentView();", app_js)

    def test_storage_plain_object_and_array_guards(self):
        storage_js = (JS_DIR / "storage.js").read_text(encoding="utf-8")
        self.assertIn("function isPlainObject(value)", storage_js)
        self.assertIn("!Array.isArray(value)", storage_js)
        self.assertIn("validWordIds = null", storage_js)

    def test_online_audio_slow_playback_rate_persistence(self):
        speech_js = (JS_DIR / "speech.js").read_text(encoding="utf-8")
        self.assertIn("audio.defaultPlaybackRate = rate;", speech_js)
        self.assertIn("audio.playbackRate = rate;", speech_js)
        self.assertIn("voicesListenerBound", speech_js)

    def test_blanking_escapes_slices_without_breaking_boundaries(self):
        utils_js = (JS_DIR / "utils.js").read_text(encoding="utf-8")
        self.assertIn("rawExample.matchAll(regex)", utils_js)
        self.assertNotIn("escapeRegex(escapeHtml(", utils_js)

    def test_flashcard_spacebar_no_double_flip(self):
        fc_js = (JS_DIR / "views/flashcardView.js").read_text(encoding="utf-8")
        self.assertIn("e.stopPropagation();", fc_js)
        self.assertIn("e.defaultPrevented", fc_js)

    def test_pwa_manifest_icons_and_service_worker(self):
        manifest_path = ROOT / "manifest.json"
        sw_path = ROOT / "sw.js"
        nojekyll_path = ROOT / ".nojekyll"

        self.assertTrue(manifest_path.exists(), "Missing manifest.json")
        self.assertTrue(sw_path.exists(), "Missing sw.js")
        self.assertTrue(nojekyll_path.exists(), "Missing .nojekyll for GitHub Pages")

        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest.get("start_url"), "./")
        self.assertEqual(manifest.get("scope"), "./")
        self.assertEqual(manifest.get("display"), "standalone")
        self.assertGreaterEqual(len(manifest.get("icons", [])), 2)

        for icon in manifest["icons"]:
            icon_file = (ROOT / icon["src"]).resolve()
            self.assertTrue(icon_file.exists(), f"Missing icon: {icon['src']}")
            if icon_file.suffix == ".png":
                self.assertEqual(
                    icon_file.read_bytes()[:8],
                    b"\x89PNG\r\n\x1a\n",
                    f"Invalid PNG signature in {icon['src']}",
                )

        apple_icon = ROOT / "icons/apple-touch-icon.png"
        self.assertTrue(apple_icon.exists())
        self.assertEqual(apple_icon.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")

        sw_text = sw_path.read_text(encoding="utf-8")
        self.assertIn("url.origin !== self.location.origin", sw_text)
        # Ensure every CSS, JS, and data JSON asset is pre-cached for offline use
        for folder in (CSS_DIR, JS_DIR, DATA_DIR):
            for asset in sorted(folder.rglob("*")):
                if asset.is_file():
                    rel = "./" + asset.relative_to(ROOT).as_posix()
                    self.assertIn(f"'{rel}'", sw_text, f"Asset {rel} missing from sw.js PRECACHE_ASSETS")

        app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertIn(".register('./sw.js'", app_js)
        self.assertIn("SKIP_WAITING", app_js)
        self.assertIn("SKIP_WAITING", sw_text)

    def test_hash_routing_bottom_nav_and_custom_confirm(self):
        app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
        self.assertIn("window.addEventListener('hashchange'", app_js)
        self.assertIn("applyRouteFromHash", app_js)
        self.assertIn('class="bottom-nav"', self.html if hasattr(self, "html") else INDEX_HTML.read_text(encoding="utf-8"))

        for jf in sorted(JS_DIR.rglob("*.js")):
            text = jf.read_text(encoding="utf-8")
            self.assertNotIn("window.confirm(", text, f"Native confirm found in {jf.relative_to(ROOT)}")
            self.assertNotIn("（SRS）", text, f"Jargon （SRS） found in {jf.relative_to(ROOT)}")
            self.assertNotIn("（Streak）", text, f"Jargon （Streak） found in {jf.relative_to(ROOT)}")

    def test_srs_intervals_lcs_shadowing_and_orphan_cleanup(self):
        srs_js = (JS_DIR / "srs.js").read_text(encoding="utf-8")
        self.assertIn("6 * HOUR_MS", srs_js)
        srs_view = (JS_DIR / "views/srsView.js").read_text(encoding="utf-8")
        self.assertIn("localState.queue.splice(", srs_view)
        self.assertIn("揭曉單字與釋義", srs_view)

        rec_js = (JS_DIR / "recognition.js").read_text(encoding="utf-8")
        self.assertIn("CONTRACTION_MAP", rec_js)
        self.assertIn("DIGIT_WORD_MAP", rec_js)
        self.assertIn("matchedTargetIndices", rec_js)

        for view_name in ("srsView.js", "flashcardView.js", "wordDetailModal.js"):
            vtext = (JS_DIR / "views" / view_name).read_text(encoding="utf-8")
            self.assertIn("renderUnsupportedShadowingHintHtml", vtext)

        storage_js = (JS_DIR / "storage.js").read_text(encoding="utf-8")
        self.assertIn("const srsKey = `custom::${wordId}`;", storage_js)
        self.assertIn("freezeAvailable", storage_js)
        self.assertIn("last7Days", storage_js)

    def test_srs_backup_shadowing_and_audio_resilience(self):
        self.assertTrue((JS_DIR / "srs.js").exists())
        self.assertTrue((JS_DIR / "recognition.js").exists())
        self.assertTrue((JS_DIR / "views/srsView.js").exists())
        self.assertTrue((JS_DIR / "views/dataManagerView.js").exists())

        storage_js = (JS_DIR / "storage.js").read_text(encoding="utf-8")
        for sym in ("exportAllUserData", "importAllUserData", "recordSrsOutcome", "getActivityStats", "addCustomWords"):
            self.assertIn(sym, storage_js)

        speech_js = (JS_DIR / "speech.js").read_text(encoding="utf-8")
        self.assertIn("splitTextForOnlineTts", speech_js)
        self.assertIn("onEngineFallback", speech_js)

        html = INDEX_HTML.read_text(encoding="utf-8")
        self.assertIn('id="btn-footer-backup"', html)

    def test_no_misleading_human_voice_copy(self):
        files_to_check = [INDEX_HTML, ROOT / "README.md", *sorted(JS_DIR.rglob("*.js"))]
        for fp in files_to_check:
            text = fp.read_text(encoding="utf-8")
            self.assertNotIn("真人例句", text, f"Found misleading copy in {fp.relative_to(ROOT)}")
            self.assertNotIn("真人發音", text, f"Found misleading copy in {fp.relative_to(ROOT)}")

    def test_search_and_storage_performance_and_cleanup_guards(self):
        search_js = (JS_DIR / "views/searchView.js").read_text(encoding="utf-8")
        self.assertIn("getAllProgressMap", search_js)
        self.assertIn("SEARCH_PAGE_SIZE", search_js)
        rm = re.search(r"function renderResultsOnly\(\)\s*\{(.*?)\n  \}", search_js, re.S)
        self.assertIsNotNone(rm, "Missing renderResultsOnly() in searchView.js")
        self.assertNotIn("getLevelProgress(", rm.group(1))
        self.assertIn("getAllProgressMap()", rm.group(1))

        storage_js = (JS_DIR / "storage.js").read_text(encoding="utf-8")
        m = re.search(r"export function clearCustomWords\(\)\s*\{(.*?)\n\}", storage_js, re.S)
        self.assertIsNotNone(m, "Missing clearCustomWords() in storage.js")
        clear_body = m.group(1)
        self.assertIn("KEYS.SAVED", clear_body)
        self.assertIn("KEYS.RECENT", clear_body)
        self.assertIn("levelId !== 'custom'", clear_body)


if __name__ == "__main__":
    unittest.main(verbosity=2)
