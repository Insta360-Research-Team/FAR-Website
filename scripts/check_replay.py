"""Exercise the flight demos and research figures in Chrome.

Run against a local preview with python3 scripts/check_replay.py [site-url].
Requires Python Playwright and Google Chrome.
"""
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from build import fingerprint

SITE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8046/'
REPLAYS = Path(__file__).resolve().parents[1] / 'assets' / 'replay'


def check_opening(browser):
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("""const gl = WebGL2RenderingContext.prototype;
        const original = gl.drawArrays;
        gl.drawArrays = function(mode, start, count) {
            if (this.canvas.id === 'view' && mode === this.POINTS) window.gtCount = count;
            return original.call(this, mode, start, count);
        };""")
    page.goto(SITE)
    assert page.inner_text('.venue') == 'ICLR 2027'
    citation = page.inner_text('.citation code')
    assert '@misc{hu2027far' in citation
    assert 'arXiv preprint, to be released' in citation
    assert 'booktitle' not in citation
    page.click('#paper-link')
    page.wait_for_selector('#soon', state='visible')
    assert page.inner_text('#soon-text') == 'The paper will be released soon.'
    page.click('#soon button')
    page.wait_for_selector('#soon', state='hidden')
    assert page.get_attribute('#code-link', 'href') == 'https://github.com/Insta360-Research-Team/FAR'
    assert page.get_attribute('#model-link', 'href') == 'https://huggingface.co/Insta360-Research/FAR_weights'
    assert page.get_attribute('#dataset-link', 'href') == 'https://huggingface.co/datasets/Insta360-Research/FAR_simulator'
    for selector in ('#code-link', '#model-link', '#dataset-link'):
        assert page.get_attribute(selector, 'aria-disabled') is None
        assert page.get_attribute(selector, 'data-soon') is None
        assert page.get_attribute(selector, 'target') == '_blank'
    ids = page.locator('#choices button').evaluate_all('buttons => buttons.map(b=>b.dataset.scene)')
    assert ids == ['neuschwanstein', 'eiffel', 'pisa', 'pantheon', 'colosseum', 'fushimi']
    for name in ids:
        page.click(f'[data-scene="{name}"]')
        page.wait_for_selector('#status', state='hidden')
        data = json.loads((REPLAYS / name / 'comparison.json').read_text())
        page.eval_on_selector('#frame', """s => {
            s.value = s.max;
            s.dispatchEvent(new Event('input'));
        }""")
        page.wait_for_function('expected=>window.gtCount===expected', arg=data['gt']['prefix'][-1])
        print('Opening GT', name, 'OK', flush=True)
    page.click('#play')
    page.wait_for_function('()=>Number(document.querySelector("#frame").value)>3')
    page.mouse.move(960, 340)
    page.mouse.down()
    page.mouse.move(1050, 380, steps=8)
    page.mouse.up()
    assert page.get_attribute('#play', 'aria-pressed') == 'true'
    page.click('#expand')
    page.click('#reset')
    page.keyboard.press('Escape')
    assert not errors, errors
    page.close()


def check_scene(page, scene):
    root = REPLAYS / scene
    timeline = json.loads((root / 'timeline.json').read_text())
    comparison = json.loads((root / 'comparison.json').read_text())
    anchors = timeline['anchors']
    assert len(comparison['path']) == len(timeline['mapSteps']) == timeline['frames'] == 600
    assert timeline['fps'] == 30 and timeline['scene'] == scene
    assert comparison['gt']['prefix'][1] > 0 and comparison['prediction']['prefix'][1] == 0
    assert timeline['mapSteps'][0] == 0 and timeline['mapSteps'][-1] == len(anchors)
    for side in ('gt', 'prediction'):
        prefix = comparison[side]['prefix']
        assert len(prefix) == len(anchors) + 1 and prefix[0] == 0 and prefix == sorted(prefix)

    if page.input_value('#run') != scene:
        page.locator(f'#run-cards button[data-value="{scene}"], #run-cards-far26 button[data-value="{scene}"]').click()
    assert page.input_value('#run') == scene
    page.wait_for_selector('#overlay.interactive')
    page.wait_for_function("""scene => {
        const video = document.querySelector('#flight-video');
        return video.readyState >= 2 && !video.paused && video.duration === 20
            && +document.querySelector('#seek').value > 15
            && document.querySelector('#flight-depth').src.includes('/' + scene + '/');
    }""", arg=scene)
    assert page.evaluate("""() => {
        const map = document.querySelector('#overlay');
        const video = document.querySelector('#flight-video');
        const labels = Array.from(document.querySelectorAll('.view-label'));
        return map.clientHeight > 300 && video.clientHeight > 150
            && labels.every(label => getComputedStyle(label).position === 'absolute')
            && new Set(labels.map(label => getComputedStyle(label).font)).size === 1;
    }"""), f'Collapsed replay or inconsistent labels in {scene}'
    page.click('#advance')
    for frame in (0, anchors[1][1], 300, 599):
        step = timeline['mapSteps'][frame]
        page.eval_on_selector('#seek', """(s, frame) => {
            s.value = frame;
            s.dispatchEvent(new Event('input'));
        }""", frame)
        page.wait_for_function("""({scene, frame, step}) => {
            const video = document.querySelector('#flight-video');
            const depth = document.querySelector('#flight-depth');
            if (!video.paused || video.seeking || Math.abs(video.currentTime*30 - frame) >= 1) return false;
            if (!step) return !depth.hasAttribute('src');
            return depth.complete && depth.naturalWidth > 0 &&
                depth.src.includes('/' + scene + '/depth-' + step + '.webp');
        }""", arg=dict(scene=scene, frame=frame, step=step))
        assert bool(page.inner_text('#depth-status')) == (step == 0)
        assert page.eval_on_selector('#flight-depth', 'img=>img.clientHeight>150')

    assert not page.inner_text('#capture-error')
    for split in (0, 100, 50):
        page.eval_on_selector('#split', """(s, value) => {
            s.value = value;
            s.dispatchEvent(new Event('input'));
        }""", split)
        assert page.locator('#overlay .ground-truth span').is_visible() == (split != 0)
        assert page.locator('#overlay .prediction span').is_visible() == (split != 100)
    page.click('#advance')
    page.wait_for_function("() => +document.querySelector('#seek').value < 120")


def check_player(browser, versions):
    page = browser.new_page(viewport={'width': 1280, 'height': 850}, reduced_motion='no-preference')
    errors = []
    def check_version(request):
        url = urlsplit(request.url)
        path = Path(url.path)
        key = path.parent.name if '/assets/replay/' in url.path else path.name
        if key in versions and url.query != 'v=' + versions[key]:
            errors.append(f'Stale cache key for {request.url}. Run scripts/build.py.')

    page.on('request', check_version)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.goto(SITE.rstrip('/') + '/#replay')
    scenes = page.locator('#run option').evaluate_all('options => options.map(o => o.value)')
    assert scenes == ['eiffel', 'neuschwanstein', 'pisa', 'pantheon', 'colosseum', 'alhambra', 'fushimi', 'bridge',
                      'newyork_city', 'rome', 'modular_neighborhood_pack', 'old_factory', 'miami_beach']
    assert page.input_value('#run') == 'eiffel'
    assert sorted(page.locator('#replay > figure .view-label').all_text_contents()) == [
        'GT', 'PREDICT', 'PREDICTED DEPTH', 'RGB PANORAMA']
    assert page.locator('.scene-source strong').all_text_contents() == ['MACARONS++', 'FAR26']
    for selector, expected in [('#run-cards', scenes[:8]), ('#run-cards-far26', scenes[8:])]:
        cards = page.locator(selector + ' button')
        assert cards.evaluate_all('buttons => buttons.map(b => b.dataset.value)') == expected
        assert cards.evaluate_all('buttons => buttons.every(b => b.scrollWidth <= b.clientWidth)')
    for scene in scenes:
        check_scene(page, scene)
        assert page.locator('.scene-cards [aria-pressed=true]').get_attribute('data-value') == scene
        assert not errors, errors
        print('3D', scene, 'OK', flush=True)
    page.set_viewport_size({'width': 390, 'height': 844})
    page.click('#next-run')
    assert page.input_value('#run') == 'eiffel'
    assert page.inner_text('#run-dataset') == 'MACARONS++'
    page.click('#previous-run')
    assert page.input_value('#run') == 'miami_beach'
    assert page.inner_text('#run-dataset') == 'FAR26'
    page.select_option('#run', 'pantheon')
    assert page.inner_text('#run-dataset') == 'MACARONS++'
    page.wait_for_function("document.querySelector('#flight-depth').src.includes('/pantheon/')")
    assert not errors, errors
    page.close()


def check_article(browser):
    page = browser.new_page(reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.goto(SITE.rstrip('/') + '/#planning')
    page.evaluate('document.fonts.ready')
    assert page.get_attribute('header a:text-is("Results")', 'href') == '#planning'
    assert page.evaluate("""() => {
        const links = document.querySelectorAll('#toc-links a');
        const sections = [...document.querySelectorAll('.chapter')];
        return links.length === sections.length + 1 && sections.every((s, i) =>
            links[i+1].hash === '#' + s.id && links[i+1].textContent === s.querySelector('h2').textContent);
    }""")
    for width in (1440, 390):
        page.set_viewport_size({'width': width, 'height': 900})
        for button in page.locator('[data-traj]').all():
            button.click()
            page.eval_on_selector('#traj-img', 'img => img.decode()')
            assert page.eval_on_selector('#traj-img', 'img => img.parentElement.href === img.src')
            assert page.get_attribute('#traj-img', 'src').endswith('/' + button.get_attribute('data-traj') + '.webp')

        page.click('[aria-controls="far26stats"]')
        assert 'four held-out FAR26 scenes' in page.inner_text('#quality-sample')
        for button in page.locator('[data-depth]').all():
            button.click()
            scene = button.get_attribute('data-depth')
            images = page.locator('.depth-grid img')
            images.evaluate_all('imgs => Promise.all(imgs.map(img => img.decode()))')
            assert images.evaluate_all('imgs => imgs.map(img => img.getAttribute("src"))') == [
                f'assets/depth-{scene}-{column}.webp' for column in range(6)]
            assert page.locator('#far26stats').is_visible() and 'FAR26' in page.inner_text('#quality-sample')
        page.click('[aria-controls="macstats"]')
        assert page.locator('#macstats').is_visible() and 'MACARONS++' in page.inner_text('#quality-sample')
        assert not page.locator('.benchmark-intro a').count()
        page.locator('.framework img').scroll_into_view_if_needed()
        page.eval_on_selector('.framework img', 'img => img.decode()')
        page.click('.pano-grid button:first-child')
        assert page.locator('#pano-modal').is_visible()
        page.keyboard.press('Escape')
        assert page.locator('#pano-modal').is_hidden()
        assert page.evaluate('!document.querySelector("main").inert && document.body.scrollWidth <= innerWidth')
        assert not errors, errors
        print('Research figures and navigation', width, 'OK', flush=True)
    page.close()


def check_without_webgl(browser):
    page = browser.new_page(viewport={'width': 1280, 'height': 850}, reduced_motion='no-preference')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.add_init_script("""const context = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type.startsWith('webgl') ? null : context.call(this, type, ...args);
        };""")
    page.goto(SITE.rstrip('/') + '/#replay')
    page.wait_for_function("""() => {
        const video = document.querySelector('#flight-video');
        return video.readyState >= 2 && document.querySelector('#map-status').textContent === '3D unavailable'
            && document.querySelector('#flight-depth').src.includes('/depth-');
    }""")
    assert not page.locator('#overlay .grip').is_visible()
    assert not errors, errors
    print('No WebGL fallback OK', flush=True)
    page.close()


if __name__ == '__main__':
    root = REPLAYS.parents[1]
    files = [root / 'site.css', root / 'assets/viewer.js', root / 'toc.js']
    versions = {p.name: fingerprint(p) for p in [*files, *REPLAYS.iterdir()]}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', args=[
            '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        check_opening(browser)
        check_player(browser, versions)
        check_article(browser)
        check_without_webgl(browser)
        browser.close()
