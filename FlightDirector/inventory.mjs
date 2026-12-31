// Local discovery. Never run a repository command, hook, filter, build or test.
import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { projectPart, sensitive, cleanLine } from './brief.mjs'

const exec = promisify(execFile)
export const hash = (value) => createHash('sha256').update(value).digest('hex')
export const skip =
  /^(?:\.|node_modules$|vendor$|__pycache__$|target$|venv$|coverage$|logs?$|dist$|build$|out$|tmp$|cache$|backups?$|secrets?$|credentials?$|private$|transcripts?$|memories$|memory$|chats?$|conversations?$|sessions?$|cloudroom$|Library$|AppData$)/i
export const excluded =
  /(?:^|[._ -])(?:cookies?|keychain|credentials?|passwords?|auth|secrets?|keys?|tokens?|local|private|memory|memories|conversations?|chats?|transcripts?|sessions?|messages?|exports?|cloudroom|state)(?:[._ -]|$)/i
export const doc =
  /(?:^|[-_ ])(?:handoff|hand[-_ ]over|takeover|status|staging|readme|architecture|decisions?|adr|testing|milestones?|roadmap|deployment|release[-_ ]notes|changelog|runbook|operations|scouts?|next[-_ ]steps|test[-_ ]report|fd-browser-report)(?:[._ -]|$)/i
export const textFile =
  /\.(?:[cm]?[jt]sx?|html?|vue|svelte|css|scss|less|py|rb|rs|sh|go|java|kt|swift|php|cs|sql|[ch](?:pp)?|md|txt|json|ya?ml|toml|xml|gradle|dart)$/i
export const stack = {
  'package.json': 'Node.js',
  'requirements.txt': 'Python',
  'pyproject.toml': 'Python',
  'go.mod': 'Go',
  'cargo.toml': 'Rust',
  gemfile: 'Ruby',
  'index.html': 'Web',
  'composer.json': 'PHP',
  'pubspec.yaml': 'Dart',
  'pom.xml': 'Java',
  dockerfile: 'Docker',
  'package.swift': 'Swift',
}
const maxFiles = 6000,
  maxBytes = 32 * 1024 * 1024
const badPath = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/
export async function directory(value, browse = false) {
  if (typeof value !== 'string' || badPath.test(value))
    throw Error('Choose a local folder.')
  const raw = value.replace(/^~(?=[/\\]|$)/, () => homedir())
  if (!path.isAbsolute(raw) || /^[/\\]{2}/.test(raw))
    throw Error('Enter an absolute local folder path or use Browse.')
  const resolved = path.resolve(raw)
  if (resolved.split(path.sep).some((x) => /^\.(?!worktrees$)/i.test(x)))
    throw Error('Hidden and credential folders are excluded.')
  const real = await fs.realpath(resolved).catch(() => null)
  if (!real || !(await fs.lstat(real)).isDirectory())
    throw Error('Folder unavailable. Check its path and access.')
  if (
    real.split(path.sep).some((x) => /^\.(?!worktrees$)/i.test(x)) ||
    (await fs.lstat(resolved)).isSymbolicLink()
  )
    throw Error('Choose the original folder, not a link.')
  if (
    !browse &&
    [path.parse(real).root, homedir(), path.dirname(homedir())].includes(real)
  )
    throw Error('Select a specific project folder.')
  return real
}
export async function browse(folder = homedir()) {
  const dir = await directory(folder, true)
  const list = (await fs.readdir(dir, { withFileTypes: true })).filter(
    (x) =>
      x.isDirectory() &&
      (!skip.test(x.name) || x.name === '.worktrees') &&
      !badPath.test(x.name),
  )
  return {
    dir,
    parent: path.dirname(dir),
    folders: list
      .map((x) => x.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 500),
    truncated: list.length > 500,
    sep: path.sep,
  }
}
async function stat(file) {
  try {
    return await fs.lstat(file)
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
async function read(file, info) {
  const fd = await fs.open(
    file,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW || 0) |
      (constants.O_NONBLOCK || 0),
  )
  try {
    const s = await fd.stat()
    if (
      !s.isFile() ||
      s.nlink !== 1 ||
      s.dev !== info.dev ||
      s.ino !== info.ino ||
      s.size !== info.size
    )
      throw Error('File changed. Preview again.')
    const buf = Buffer.alloc(s.size)
    if ((await fd.read(buf, 0, s.size, 0)).bytesRead !== s.size)
      throw Error('File changed. Preview again.')
    return buf
  } finally {
    await fd.close()
  }
}
// Use plumbing that reads the index and object store only. In particular,
// git status and diff can run clean filters defined in the user's config.
async function history(root) {
  const marker = await stat(path.join(root, '.git'))
  if (!marker) return null
  if (marker.isSymbolicLink() || (!marker.isFile() && !marker.isDirectory()))
    throw Error('Unsafe Git metadata. Select a real checkout.')
  const git = async (...args) =>
    (
      await exec(
        'git',
        [
          '--no-optional-locks',
          '--no-pager',
          '-c',
          'core.fsmonitor=false',
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'log.showSignature=false',
          '-C',
          root,
          ...args,
        ],
        {
          windowsHide: true,
          timeout: 5000,
          maxBuffer: 8 * 1024 * 1024,
          encoding: 'utf8',
          env: {
            ...Object.fromEntries(
              Object.entries(process.env).filter(
                ([k]) => !k.startsWith('GIT_'),
              ),
            ),
            GIT_OPTIONAL_LOCKS: '0',
            GIT_TERMINAL_PROMPT: '0',
            GIT_NO_LAZY_FETCH: '1',
            GIT_ALLOW_PROTOCOL: '',
            GIT_NO_REPLACE_OBJECTS: '1',
            ...(args[0]==='config'?{}:{
              GIT_CONFIG_NOSYSTEM: '1',
              GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
            }),
          },
        },
      )
    ).stdout
  try {
    if ((await git('rev-parse', '--show-prefix')).trim()) throw Error()
    const branch = (
      await git('symbolic-ref', '--short', '-q', 'HEAD').catch(() => '')
    ).trim()
    const head = (
      await git('rev-parse', '--verify', 'HEAD').catch(() => '')
    ).trim()
    const log = head
      ? (
          await git(
            'log',
            '--no-show-signature',
            '-8',
            '--format=%H%x09%cs%x09%s',
          )
        )
          .trim()
          .split('\n')
          .map((row) => {
            const [id, date, subject] = row.split('\t')
            return {
              id,
              date,
              subject: cleanLine(subject)?.slice(0, 140) || 'Subject omitted',
            }
          })
      : []
    const tracked = new Map(),
      ignored = new Set(
        (
          await git(
            'ls-files',
            '--cached',
            '--ignored',
            '--exclude-standard',
            '-z',
          )
        ).split('\0'),
      )
    for (const row of (await git('ls-files', '--stage', '-z')).split('\0')) {
      const i = row.indexOf('\t')
      if (i > 0) tracked.set(row.slice(i + 1), row.slice(0, i).split(' ')[1])
    }
    const names = new Set(
      (
        await git(
          'ls-files',
          '--cached',
          '--others',
          '--exclude-standard',
          '-z',
        )
      )
        .split('\0')
        .filter((n) => n && !ignored.has(n)),
    )
    const deleted = (await git('ls-files', '--deleted', '-z'))
      .split('\0')
      .filter(Boolean)
    const staged = head
      ? (
          await git(
            'diff-index',
            '--cached',
            '--no-ext-diff',
            '--no-textconv',
            '--no-renames',
            '--name-only',
            '-z',
            'HEAD',
            '--',
          )
        )
          .split('\0')
          .filter(Boolean)
      : [...tracked.keys()]
    // Ask only for settings and attributes. Never run git status, a clean filter or a hook.
    const auto = /^(true|input)$/i.test((await git('config','--type=bool-or-str','--get','core.autocrlf').catch(()=>'')).trim())
    async function checkLines(names) {
      const allowed=new Set()
      for(let i=0;i<names.length;i+=32){
        const attrs=(await git('check-attr','-z','text','eol','filter','working-tree-encoding','--',...names.slice(i,i+32)).catch(()=>'')).split('\0')
        for(let j=0;j+11<attrs.length;j+=12){
          const text=attrs[j+2],eol=attrs[j+5]
          if(attrs[j+8]!=='unspecified'||attrs[j+11]!=='unspecified')continue
          if(text==='set'||text==='auto'||(text==='unspecified'&&(auto||eol==='lf'||eol==='crlf')))allowed.add(attrs[j])
        }
      }
      return allowed
    }
    const trees = (
      await git('worktree', 'list', '--porcelain', '-z').catch(() => '')
    )
      .split('\0\0')
      .map((record) => {
        const [loc, sha, ref] = record.split('\0')
        return {
          folder: loc.slice(9),
          id: sha?.slice(5, 12),
          branch: cleanLine(ref?.replace(/^branch refs\/heads\//, '')),
        }
      })
      .filter(
        (t) =>
          t.folder &&
          path.relative(root,t.folder) !== '' &&
          t.id &&
          t.branch &&
          !badPath.test(t.folder),
      )
      .slice(0, 20)
    const lastEdit = async (file) =>
      head
        ? (
            await git(
              'log',
              '--no-show-signature',
              '-1',
              '--format=%h %cs',
              '--',
              ':(literal)' + file,
            ).catch(() => '')
          ).trim()
        : ''
    return {
      checkLines, lastEdit,
      deleted,
      head,
      branch: cleanLine(branch) || 'Detached HEAD',
      log,
      trees,
      names,
      tracked,
      staged,
    }
  } catch {
    throw Error(
      'Could not inspect this Git checkout safely. Verify that Git is installed and that the folder is accessible.',
    )
  }
}
// In unversioned copies honor simple .gitignore rules conservatively. A
// negation cannot re-include something previously excluded.
function ignores(raw) {
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^[#!]/.test(s))
    .map((s) => s.replace(/^\//, '').replace(/\/$/, ''))
    .filter(Boolean)
}
export async function inventory(folder, selected = []) {
  const root = await directory(folder),
    identity = await fs.lstat(root)
  const git = await history(root)
  const endings=[],warnings = [],
    stackNames = new Set(),
    commands = new Set(),
    documents = [],
    available = [],
    changes = [],
    sources = new Map()
  const handoff = await stat(path.join(root, 'HANDOFF.md'))
  const digest = createHash('sha256')
  digest.update(
    JSON.stringify([
      root,
      identity.dev,
      identity.ino,
      git?.head,
      git?.branch,
      git?.staged,
      git?.deleted,
      handoff?.ino,
      handoff?.mtimeMs,
    ]),
  )
  let count = 0,
    skipped = 0,
    total = 0,
    visits = 0,
    limited = false,
    tests = 0,
    omitted = 0,
    privateCount = 0
  const wanted = new Set(selected)
  const directories = new Set()
  if (git)
    for (const f of git.names) {
      for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1))
        directories.add(f.slice(0, i))
    }
  async function walk(base, relative = '', depth = 0, rules = []) {
    if (depth > 16) {
      limited = true
      return
    }
    if (!git) {
      const ignoreFile = path.join(base, '.gitignore'),
        info = await stat(ignoreFile)
      if (info) {
        if (!info.isFile() || info.nlink !== 1 || info.size > 64000)
          throw Error('Cannot safely read ignore rules.')
        const raw = (await read(ignoreFile, info)).toString()
        rules = rules.concat(
          ignores(raw).map((pattern) => ({ prefix: relative, pattern })),
        )
      }
    }
    const entries = await fs.readdir(base, { withFileTypes: true })
    entries.sort(
      (a, b) =>
        Number(b.isFile()) - Number(a.isFile()) || a.name.localeCompare(b.name),
    )
    for (const e of entries) {
      if (++visits > maxFiles) {
        limited = true
        return
      }
      const name = e.name, abs = path.join(base, name)
      let f = relative + name
      if(git && process.platform==='darwin' && !e.isSymbolicLink()){
        const index=e.isDirectory()?directories:git.names
        const nfc=relative+name.normalize('NFC')
        if(!index.has(f) && nfc!==f && index.has(nfc)){
          // Use Git's spelling only if the two names locate the same entry.
          const disk=await stat(abs), indexed=await stat(path.join(base,name.normalize('NFC')))
          if(disk && indexed && disk.ino && disk.dev===indexed.dev && disk.ino===indexed.ino && !indexed.isSymbolicLink())f=nfc
        }
      }
      if (
        skip.test(name) ||
        excluded.test(name) ||
        badPath.test(name) ||
        e.isSymbolicLink() ||
        (!e.isFile() && !e.isDirectory()) ||
        (git
          ? !(e.isDirectory() ? directories : git.names).has(f)
          : rules.some(({ prefix, pattern }) =>
              path.matchesGlob(
                pattern.includes('/') ? f.slice(prefix.length) : name,
                pattern,
              ),
            ))
      ) {
        skipped++
        continue
      }
      const info = await stat(abs)
      if (!info || info.isSymbolicLink()) {
        skipped++
        continue
      }
      if (info.isDirectory()) {
        if (path.relative(abs, await fs.realpath(abs))) {
          skipped++
          continue
        }
        if (await stat(path.join(abs, '.git'))) {
          skipped++
          continue
        }
        await walk(abs, f + '/', depth + 1, rules)
        continue
      }
      if (!info.isFile() || info.nlink !== 1) {
        skipped++
        continue
      }
      if (/\.py$/i.test(name)) stackNames.add('Python')
      if (/\.tsx?$/i.test(name)) stackNames.add('TypeScript')
      count++
      digest.update(
        JSON.stringify([
          f,
          info.size,
          info.mtimeMs,
          info.ino,
          git?.tracked.get(f),
        ]),
      )
      const lower = name.toLowerCase()
      if (Object.hasOwn(stack, lower)) stackNames.add(stack[lower])
      if (/(?:^|\/)(?:tests?\/|test_|[^/]+[._](?:spec|test)\.)/i.test(f))
        tests++
      const note = /\.(md|txt)$/i.test(name) && doc.test(name)
      if (
        !textFile.test(name) ||
        info.size > 220000 ||
        total + info.size > maxBytes
      ) {
        if (note || total + info.size > maxBytes) limited = true
        skipped++
        continue
      }
      total += info.size
      const bytes = await read(abs, info)
      digest.update(hash(bytes))
      if (git) {
        const oid = git.tracked.get(f)
        const matches=b=>createHash(oid.length===64?'sha256':'sha1').update('blob '+b.length+'\0').update(b).digest('hex')===oid
        if (!oid || !matches(bytes)){
          changes.push([f,oid?'Modified':'Untracked'])
          if(oid && !bytes.includes(0) && bytes.includes('\r\n') && !/\r(?!\n)/.test(bytes.toString('latin1')) && matches(Buffer.from(bytes.toString('latin1').replace(/\r\n/g,'\n'),'latin1')))endings.push(f)
        }
      }
      if (bytes.includes(0)) continue
      const content = bytes.toString('utf8')
      if (content.includes('\ufffd')) continue
      if (note && documents.length >= 80) limited = true
      if (note && documents.length < 80)
        documents.push({ name: f, content, modified: info.mtimeMs })
      if (lower === 'package.json') {
        try {
          const p = JSON.parse(content)
          for (const k of ['test', 'build', 'start', 'dev'])
            if (typeof p.scripts?.[k] === 'string') commands.add('npm run ' + k)
        } catch {}
      }
      if (
        sensitive(content) ||
        sensitive(f) ||
        /["\'](?:messages|chat|conversation|transcript|(?:agent_?)?memor(?:y|ies))["\']\s*:\s*[\[{]/i.test(
          content,
        )
      ) {
        privateCount++
        continue
      }
      if (!note && (f.length>200 || !f.split('/').every(projectPart))) {omitted++;continue}
      if (!note) {
        available.push({ name: f, size: info.size })
        if (wanted.has(f)) sources.set(f, content)
      }
    }
  }
  await walk(root)
  if (git) {
    if(endings.length){
      const clean=await git.checkLines(endings)
      for(let i=changes.length-1;i>=0;i--)if(clean.has(changes[i][0]))changes.splice(i,1)
    }
    for (const n of git.deleted)
      if (!n.split('/').some((k) => skip.test(k) || excluded.test(k)))
        changes.push([n, 'Deleted'])
    for (const n of git.staged)
      if (!n.split('/').some((k) => skip.test(k) || excluded.test(k)))
        changes.push([n, 'Staged'])
  }
  if (git && git.head) {
    for (const d of documents
      .filter((d) => /handoff|staging/i.test(d.name))
      .slice(0, 10)) {
      if (changes.some(([f]) => f === d.name)) {
        d.local = true
        continue
      }
      const revision = await git.lastEdit(d.name)
      if (/^[a-f0-9]+ \d{4}-\d{2}-\d{2}$/.test(revision)) d.revision = revision
    }
  }
  if (wanted.size !== sources.size)
    throw Error('Some selected files are no longer available. Preview again.')
  if (limited)
    warnings.push(
      'Partial inventory. A scan limit was reached. Select a narrower folder to inspect more files.',
    )
  if (!git)
    warnings.push(
      'No Git history at this folder. Previous revisions are unknown.',
    )
  if (git && !git.head) warnings.push('This repository has no commits yet.')
  if (changes.length)
    warnings.push('Local changes detected. Test results for HEAD may be stale.')
  if (git?.trees.length)
    warnings.push(
      'Other checkouts exist. Confirm the intended branch before relying on this history.',
    )
  if(omitted)warnings.push(omitted+" file(s) left out because their names are too long or contain unsupported characters. Rename them and try again.")
  if (privateCount)
    warnings.push('Potentially sensitive files excluded from the copy list.')
  if (handoff)
    warnings.push('HANDOFF.md already exists. FD will leave it untouched.')
  const info = {
    root,
    name: path.basename(root),
    stamp: digest.digest('hex'),
    existing: !!handoff,
    count,
    tests,
    skipped,
    stack: [...stackNames],
    commands: [...commands],
    available,
    warnings,
    changes: changes.filter(([n]) => !sensitive(n)).slice(0, 80),
    changeCount: changes.length,
    git: git
      ? { head: git.head, branch: git.branch, log: git.log, trees: git.trees }
      : null,
  }
  return { info, documents, sources }
}
