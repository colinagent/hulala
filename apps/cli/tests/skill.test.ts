/**
 * The install-time publisher: the release's skill lands in the shared agent home.
 *
 * Every test injects `DSH_AGENTS_HOME`, so nothing here can reach the real
 * `~/.agents`. The package side is a fixture directory with the one file
 * `packageRelease.ts` puts in an archive.
 */
import { afterEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MANAGED_SKILL_FILE, publishPackagedSkill } from '../src/distribution/skill.ts'

const roots: string[] = []
const savedAgentsHome = process.env.DSH_AGENTS_HOME

afterEach(async () => {
  if (savedAgentsHome === undefined) delete process.env.DSH_AGENTS_HOME
  else process.env.DSH_AGENTS_HOME = savedAgentsHome
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A temp directory registered for cleanup. */
async function temporary(label: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), label))
  roots.push(root)
  return root
}

/** A release directory carrying one rendered skill. */
async function packageWithSkill(body: string): Promise<string> {
  const root = await temporary('hulala-skill-package-')
  await mkdir(join(root, 'skills', 'hulala'), { recursive: true })
  await writeFile(join(root, MANAGED_SKILL_FILE), body, 'utf8')
  return root
}

test('the packaged skill is copied into the agent home the provider scans', async () => {
  const agents = await temporary('hulala-skill-home-')
  process.env.DSH_AGENTS_HOME = agents
  const published = await publishPackagedSkill(await packageWithSkill('render 1.0.0\n'))
  expect(published.status).toBe('written')
  expect(published.path).toBe(join(agents, MANAGED_SKILL_FILE))
  expect(await readFile(published.path as string, 'utf8')).toBe('render 1.0.0\n')
  // Readable by the agent process, and never a secret.
  expect((await stat(published.path as string)).mode & 0o777).toBe(0o644)
})

test('the same release copies nothing twice, and the next release replaces it', async () => {
  const agents = await temporary('hulala-skill-home-')
  process.env.DSH_AGENTS_HOME = agents
  const first = await publishPackagedSkill(await packageWithSkill('render 1.0.0\n'))
  expect((await publishPackagedSkill(await packageWithSkill('render 1.0.0\n'))).status).toBe('unchanged')
  const next = await publishPackagedSkill(await packageWithSkill('render 2.0.0\n'))
  expect(next.status).toBe('written')
  expect(await readFile(first.path as string, 'utf8')).toBe('render 2.0.0\n')
})

test('a package without the file is not an error', async () => {
  process.env.DSH_AGENTS_HOME = await temporary('hulala-skill-home-')
  const bare = await temporary('hulala-skill-bare-')
  expect(await publishPackagedSkill(bare)).toEqual({ status: 'absent' })
})

test('an unwritable agent home is reported, never thrown', async () => {
  const agents = await temporary('hulala-skill-home-')
  process.env.DSH_AGENTS_HOME = agents
  // A file where the `skills` directory belongs: mkdir fails with ENOTDIR.
  await writeFile(join(agents, 'skills'), 'not a directory', 'utf8')
  const published = await publishPackagedSkill(await packageWithSkill('render\n'))
  expect(published.status).toBe('failed')
  expect(published.reason).toBeTruthy()
})
