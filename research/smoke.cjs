const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const root = path.resolve(process.argv[2])
const profile = fs.mkdtempSync(path.join(root, 'Smoke-'))
const exe = path.join(root, 'App', 'Orca.exe')
const { chromium } = require(path.resolve(process.argv[3] || '.', 'node_modules/playwright'))
const env = {
  ...process.env,
  ORCA_BACKGROUND_LAUNCH: '1',
  ORCA_USER_DATA_DIR: profile,
  ORCA_USER_DATA_PATH: profile,
  ORCA_RESEARCH_BUILD: '1'
}

async function checkBackground(page, pid, scans) {
  const runtime = JSON.parse(fs.readFileSync(path.join(profile, 'orca-runtime.json'), 'utf8'))
  assert.equal(runtime.pid, pid)
  const repo = path.join(profile, 'fixture')
  const skill = path.join(repo, '.agents', 'skills', 'orca-smoke-fixture')
  fs.mkdirSync(skill, { recursive: true })
  fs.writeFileSync(
    path.join(skill, 'SKILL.md'),
    '---\nname: orca-smoke-fixture\ndescription: Isolated discovery fixture\n---\nFixture\n'
  )
  const run = (command, args) =>
    execFileSync(command, args, {
      env,
      cwd: repo,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000
    })
  run('git', ['init', '-q', '-b', 'main'])
  run('git', [
    '-c',
    'user.name=Orca Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--allow-empty',
    '-qm',
    'Fixture'
  ])
  const cli = (...args) =>
    JSON.parse(run(path.join(root, 'App/resources/bin/orca.exe'), [...args, '--json']))
  assert.equal(cli('repo', 'list')._meta.runtimeId, runtime.runtimeId)
  assert(cli('repo', 'add', '--path', repo, '--kind', 'git').ok)
  const result = await page.evaluate(async (worktreePath) => {
    const { git, skills } = window.api
    const requestToken = 'smoke-cancel-' + Date.now()
    const pending = git.status({ worktreePath, requestToken }).then(
      () => false,
      (e) => /abort/i.test(e.message)
    )
    await git.cancelStatus({ requestToken })
    const cancelled = await pending
    const recovered = Boolean(await git.status({ worktreePath }))
    const target = { sourceKinds: ['repo'], names: ['orca-smoke-fixture'] }
    const discovered = await skills.discover({ ...target, refresh: true })
    const empty = await skills.discover({ ...target, names: ['orca-smoke-missing'] })
    return { cancelled, recovered, found: discovered.skills.length, missing: empty.skills.length }
  }, repo)
  console.log('Background checks', result)
  assert.deepEqual(result, { cancelled: true, recovered: true, found: 1, missing: 0 })
  const home = { sourceKinds: ['home', 'bundled'], names: ['orca-smoke-missing'] }
  await page.evaluate((target) => window.api.skills.discover({ ...target, refresh: true }), home)
  await delay(500)
  const initial = scans()
  assert(initial > 0, 'Missing filtered skill discovery diagnostics')
  // A second focus check past the old 10s disk TTL must reuse the home inventory.
  await delay(16000)
  await page.evaluate((target) => window.api.skills.discover(target), home)
  await delay(500)
  assert.equal(scans(), initial, 'Repeated background home skill walk')
  console.log('Git cancellation, recovery, skill discovery and cache passed')
  if (process.argv.includes('--codex-live') || process.argv.includes('--antigravity-live')) {
    const project = cli('repo', 'list').result.repos.find((item) => item.displayName === 'fixture')
    assert(project)
    if (process.argv.includes('--codex-live')) await checkCloud(page, project.id, 'codex')
    if (process.argv.includes('--antigravity-live')) await checkCloud(page, project.id, 'antigravity')
  }
}

// Optional live checks use only newly created test threads and synthetic prompts.
async function checkCloud(page, project, provider) {
  const agy = provider === 'antigravity'
  const key = 'orca.research.desk.v1'
  const id = `${project}/cloud/${provider}-test`
  const name = `Orca E2E ${provider}`
  const environment = process.env.ORCA_TEST_CLOUD_ENV
  if (!agy && !environment) throw new Error('Set ORCA_TEST_CLOUD_ENV to the test environment ID')
  await page.evaluate(
    ({ key, id, name, project, agy }) => {
      const data = JSON.parse(localStorage.getItem(key) || '{"lines":{},"links":{},"cloud":[]}')
      data.lines[project] = []
      data.links[id] = {
        line: '',
        name,
        cloud: true,
        cloudChat: { treeId: 'test', updated: Date.now(), ...(agy ? { provider: 'antigravity' } : {}) }
      }
      localStorage.setItem(key, JSON.stringify(data))
    },
    { key, id, name, project, agy }
  )
  const log = page.locator('.rd-desk [role=log]')
  const model = page.getByLabel('模型', { exact: true })
  const speed = page.getByLabel('云端速度', { exact: true })
  const effort = page.getByLabel('思考强度', { exact: true })
  const draft = page.getByLabel('云对话消息')
  const sync = () => page.getByRole('button', { name: '刷新历史' }).waitFor({ timeout: 125000 })
  const open = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.rd-desk .rd-row button').filter({ hasText: name }).first().click()
    await log.waitFor()
    await model.locator('option').nth(1).waitFor({ state: 'attached', timeout: 35000 })
  }
  async function send(tag, n) {
    await draft.fill(`Do not use tools or access files. Reply only ${tag}`)
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await page.waitForFunction(
      (expected) =>
        !!document.querySelector('.rd-desk [role=alert]') ||
        (document.querySelectorAll('.rd-desk [role=log] .self-end').length === expected &&
          document.querySelectorAll('.rd-desk .rd-answer').length >= expected &&
          !Array.from(document.querySelectorAll('.rd-desk button')).some((b) =>
            b.textContent.includes('停止接收')
          )),
      n,
      { timeout: 150000 }
    )
    assert.equal(await page.locator('.rd-desk [role=alert]').count(), 0)
    if (!agy) await sync()
    assert.equal(await draft.inputValue(), '')
    assert.equal(await log.locator('.self-end').count(), n)
    assert((await log.locator('.rd-answer').last().innerText()).trim() === tag)
    const saved = await page.evaluate(
      ({ key, id }) => JSON.parse(localStorage.getItem(key)).links[id],
      { key, id }
    )
    assert(saved.uuid && (agy || saved.cloudChat.account))
    console.log(provider, 'turn', n, 'confirmed')
    return saved.uuid
  }
  await open()
  if (agy) {
    assert.equal(await speed.count(), 0)
    await model.selectOption({ index: 1 })
    if ((await effort.locator('option').count()) > 1) await effort.selectOption({ index: 1 })
    const first = await send('ORCA_AGY_OK', 1)
    assert(first === (await send('ORCA_AGY_NEXT', 2)))
    return
  }
  await page.getByLabel('云环境', { exact: true }).selectOption('custom')
  await page.getByLabel('云环境 ID').fill(environment)
  await model.selectOption({ index: 1 })
  await effort.selectOption('low')
  await speed.selectOption('fast')
  const first = await send('ORCA_FAST_OK', 1)
  await open()
  await sync()
  assert.equal(await speed.inputValue(), 'fast')
  await speed.selectOption('standard')
  await effort.selectOption('medium')
  assert(first === (await send('ORCA_STANDARD_OK', 2)))
  await open()
  await sync()
  assert.equal(await speed.inputValue(), 'standard')
  assert.equal(await effort.inputValue(), 'medium')
  assert.equal(await log.locator('.self-end').count(), 2)
  assert.equal(await log.locator('.rd-answer').count(), 2)
}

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
      stdio: ['ignore', 'pipe', 'pipe'],
      env
    }
  )
  let browser
  const failures = new Set()
  let homeScans = 0
  for (const stream of [proc.stdout, proc.stderr]) {
    let tail = ''
    stream.setEncoding('utf8')
    stream.on('data', (part) => {
      const lines = (tail + part).split(/\r?\n/)
      tail = lines.pop().slice(-4096)
      for (const line of lines) {
        const problem = line.match(/Error occurred in handler for '[\w:-]+'|UnhandledPromiseRejection|Uncaught Exception/i)
        if(problem) failures.add(problem[0])
        if (
          line.includes('[skills] scan') &&
          line.includes('filtered=true') &&
          line.includes('matched=0') &&
          line.includes('home-codex')
        )
          homeScans++
      }
    })
  }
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
        if (
          (await button.count()) &&
          (await page.locator('.rd-desk').count()) &&
          fs.existsSync(path.join(profile, 'orca-runtime.json'))
        ) {
          await page.setViewportSize({ width: 1360, height: 820 })
          page.on('pageerror', () => {
            failures.add('Renderer page error')
          })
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
          await checkBackground(page, proc.pid, () => homeScans)
          assert.deepEqual([...failures], [], 'Unexpected errors in desktop checks: '+[...failures].join(', '))
          return
        }
      }
      await delay(500)
    }
    throw new Error('Research sidebar or dashboard missing')
  } finally {
    if (browser) {
      await Promise.race([
        browser
          .newBrowserCDPSession()
          .then((cdp) => cdp.send('Browser.close'))
          .catch(() => {}),
        delay(4000)
      ])
      await Promise.race([browser.close().catch(() => {}), delay(2000)])
    }
    for (let i = 0; i < 20 && proc.exitCode === null; i++) {
      await delay(250)
    }
    if (proc.exitCode === null) proc.kill()
    proc.stdout.destroy()
    proc.stderr.destroy()
  }
}
smoke().then(
  () => process.exit(0),
  (e) => {
    console.error(e)
    process.exit(1)
  }
)
