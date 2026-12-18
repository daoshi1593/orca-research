const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const root = path.resolve(process.argv[2])
const profile = fs.mkdtempSync(path.join(root, 'Smoke-'))
const exe = path.join(root, 'App', 'Orca.exe')
const { chromium } = require(path.resolve(process.argv[3] || '.', 'node_modules/playwright'))
async function smoke() {
  const proc = spawn(
    exe,
    [
      '--user-data-dir=' + profile,
      '--remote-debugging-port=0',
      '--remote-debugging-address=127.0.0.1'
    ],
    {
      cwd: path.dirname(exe),
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        ORCA_BACKGROUND_LAUNCH: '1',
        ORCA_USER_DATA_PATH: profile,
        ORCA_RESEARCH_BUILD: '1'
      }
    }
  )
  let browser
  try {
    const portPath = path.join(profile, 'DevToolsActivePort')
    for (let i = 0; i < 180 && !fs.existsSync(portPath) && proc.exitCode === null; i++) {
      await delay(500)
    }
    const port = Number(fs.readFileSync(portPath, 'utf8').split('\n')[0])
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 15000 })
    for (let i = 0; i < 120; i++) {
      for (const page of browser.contexts()[0].pages()) {
        if (!page.url().startsWith('file:')) continue
        const button = page.locator('.rd-side [data-research-update]')
        if ((await button.count()) && (await page.locator('.rd-desk').count())) {
          const state = await page.evaluate(async () => ({
            state: await window.api.updater.researchState(),
            version: await window.api.updater.getVersion(),
            start: typeof window.api.updater.researchStart
          }))
          console.log(await button.textContent(), state)
          if (
            state.start !== 'function' ||
            state.state.busy ||
            state.state.message !== '仅限本机研究版' ||
            state.version !==
              fs.readFileSync(path.join(root, 'App/resources/research-build'), 'utf8')
          )
            throw new Error('Unexpected research API')
          return
        }
      }
      await delay(500)
    }
    throw new Error('Research sidebar or dashboard missing')
  } finally {
    if (browser) {
      await (await browser.newBrowserCDPSession()).send('Browser.close').catch(() => {})
      await browser.close().catch(() => {})
    }
    for (let i = 0; i < 20 && proc.exitCode === null; i++) {
      await delay(250)
    }
    if (proc.exitCode === null) proc.kill()
  }
}
smoke().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
