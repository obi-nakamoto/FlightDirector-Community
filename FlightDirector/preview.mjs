// One sandbox per review. Only the installer sees the network. Never pass a
// project's script text to a shell, reuse a user's npm config or run lifecycle hooks.
import {
  planStack,
  hasServices,
  inFolder,
  pythonPackages,
  databaseRunner,
  envKey,
  dbEnv,
} from './stack.mjs'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import http from 'node:http'
import {projectPart} from './brief.mjs'

export class PreviewUnavailable extends Error {}
export const serverEntry = '/'
export const previewPhases = [
  'Preparing app',
  'Installing dependencies',
  'Building app',
  'Preparing database',
  'Starting services',
  'Starting server',
  'Browser tests',
]

function manifest(files) {
  try {
    return JSON.parse(files['package.json'] || '{}') || {}
  } catch {
    return {}
  }
}
export function detectPreview(files) {
  return hasServices(files) ? { stack: true } : detectNode(files)
}
function detectNode(files) {
  const pkg = manifest(files)
  const scripts = pkg.scripts || {}
  const entry = [
    'server.mjs',
    'server.js',
    'server.cjs',
    'src/server.js',
    'src/server.mjs',
    'src/server.cjs',
  ].find((k) => Object.hasOwn(files, k))
  const listener = [
    'app.js',
    'app.mjs',
    'index.js',
    'index.mjs',
    'app.cjs',
    'index.cjs',
  ].find(
    (k) =>
      /\.listen\s*\(/.test(files[k]) &&
      /(?:node:)?http|express|fastify|koa/.test(files[k]),
  )
  const build =
    scripts.build ||
    (Object.hasOwn(files, 'build.mjs')
      ? 'node build.mjs'
      : Object.hasOwn(files, 'build.js')
        ? 'node build.js'
        : '')
  const start =
    scripts.start ||
    (entry || listener ? 'node ' + (entry || listener) : '') ||
    (scripts.dev && !build ? scripts.dev : '')
  return start || build ? { build, start } : null
}

function safePath(name) {
  return (
    typeof name === 'string' &&
    name.length <= 200 &&
    name
      .split('/')
      .every(
        (s) =>
          projectPart(s) &&
          !s.endsWith('.') &&
          !/^(node_modules|\.npmrc|\.env.*|\.git|con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(
            s,
          ),
      )
  )
}
function command(script, build) {
  const parts = String(script).trim().split(/\s+/)
  if (
    build &&
    parts[0] === 'tsc' &&
    (parts.length === 1 || parts.slice(1).join(' ') === '-p tsconfig.json')
  )
    return ['node_modules/typescript/bin/tsc', ...parts.slice(1)]
  if (build && parts.join(' ') === 'tsc -b')
    return ['node_modules/typescript/bin/tsc', '-b']
  if (build && parts.join(' ') === 'vite build')
    return ['node_modules/vite/bin/vite.js', 'build']
  const name = parts[1]?.replace(/^\.\//, '')
  if (
    parts.length !== 2 ||
    parts[0] !== 'node' ||
    !safePath(name) ||
    name.startsWith('-') ||
    !/\.[cm]?js$/i.test(name)
  )
    throw Error(
      'Use a direct node file.js ' +
        (build
          ? 'build script, tsc or vite build.'
          : 'start script serving the UI and API at /.') +
        ' Shell commands are disabled.',
    )
  return [name]
}
const native =
  process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')
const running = new Set()
export const previewsRunning = () => running.size > 0
const containers = new Set()
const roots = new Set()
export function stopPreviews() {
  for (const p of running) p.stop()
  for (const dir of roots) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {}
  }
  for (const id of containers)
    spawn('docker', ['rm', '-f', id], { stdio: 'ignore' })
      .on('error', () => {})
      .unref()
}
function launch(exe, args, cwd, env, signal, timeout, input) {
  signal.throwIfAborted()
  const child = spawn(exe, args, {
    cwd,
    env,
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let log = '',
    out = '',
    ended = false,
    timeoutHit = false,
    error = ''
  const killGroup = () => {
    if (process.platform !== 'win32' && child.pid)
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
  }
  child.once('exit', killGroup)
  const stop = () => {
    if (!ended) {
      killGroup()
      child.kill('SIGKILL')
    }
  }
  const job = { stop }
  running.add(job)
  signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(() => {
    timeoutHit = true
    stop()
  }, timeout)
  child.on('error', (e) => {
    error = e.message
  })
  child.stderr.on('data', (d) => {
    log = (log + d).slice(-4096)
  })
  child.stdout.on('data', (d) => {
    if (input !== undefined) {
      if (out.length < 6000000) out += d
      else stop()
    } else log = (log + d).slice(-4096)
  })
  child.stdin.on('error', () => {})
  const diagnostic = () =>
    log
      .trim()
      .replaceAll(cwd, '[preview]')
      .replaceAll(os.homedir(), '[home]')
      .replace(/\/private\/tmp\/fd-review-[a-zA-Z0-9]+/g, '[preview]')
      .slice(-730)
  const interactive =
    exe === 'docker' &&
    args[0] === 'exec' &&
    args[1] === '-i' &&
    input === undefined
  if (!interactive) child.stdin.end(input)
  const done = new Promise((resolve) =>
    child.once('close', (code) => {
      ended = true
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      running.delete(job)
      resolve({ code, out })
    }),
  )
  return {
    ...job,
    diagnostic,
    async finish() {
      if (interactive && !ended) {
        child.stdin.end()
        await Promise.race([done, wait(600)])
      }
      stop()
      await done
    },
    done,
    get ended() {
      return ended
    },
    async check() {
      const { code } = await done
      signal.throwIfAborted()
      const reason =
        error ||
        (timeoutHit
          ? 'Timed out after ' + timeout / 1000 + 's'
          : diagnostic()) ||
        'Process exited with code ' + code
      if (
        error ||
        /sandbox-exec:|error pulling image|cannot connect to the docker daemon/i.test(
          reason,
        )
      )
        throw new PreviewUnavailable(
          'Preview environment unavailable. ' + reason,
        )
      if (code !== 0 || timeoutHit) throw Error(reason)
      return out
    },
  }
}

function environment(cwd) {
  return {
    HOME: cwd,
    TMPDIR: cwd,
    TEMP: cwd,
    TMP: cwd,
    PATH: path.dirname(process.execPath) + path.delimiter + '/usr/bin:/bin',
    OPENSSL_CONF: os.devNull,
    LANG: 'en_US.UTF-8',
    CI: 'true',
    HOST: '127.0.0.1',
    PORT: '3200',
    NODE_ENV: 'test',
    ...(process.platform === 'win32'
      ? { SystemRoot: process.env.SystemRoot }
      : {}),
  }
}
async function install(files, dir, signal) {
  const pkg = manifest(files)
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  if (!Object.keys(deps).length) return false
  if (Object.keys(deps).length > 80)
    throw Error('Preview supports up to 80 direct dependencies.')
  for (const [name, range] of Object.entries(deps)) {
    if (
      !/^(?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*$/i.test(name) ||
      typeof range !== 'string' ||
      !/^(?:latest|[~^<>=* v\d][\w.*+~^<>= |\-]{0,90})$/.test(range)
    )
      throw Error(
        'Use a public npm version for ' +
          name.slice(0, 100) +
          '. URLs, local and Git dependencies are disabled.',
      )
  }
  const npm = [
    path.resolve(
      path.dirname(process.execPath),
      '../lib/node_modules/npm/bin/npm-cli.js',
    ),
    path.resolve(
      path.dirname(process.execPath),
      'node_modules/npm/bin/npm-cli.js',
    ),
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .filter(Boolean)
      .map((p) =>
        path.join(
          p,
          process.platform === 'win32'
            ? 'node_modules/npm/bin/npm-cli.js'
            : 'npm',
        ),
      ),
  ].find((f) => {
    try {
      return fs.realpathSync(f).endsWith('npm-cli.js')
    } catch {
      return false
    }
  })
  if (!npm)
    throw new PreviewUnavailable(
      'Install npm alongside Node to preview projects with dependencies.',
    )
  // Install before writing source. Only the dependency map goes to npm.
  await fsp.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ private: true, dependencies: deps }),
  )
  const args = [
    'install',
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    '--no-bin-links',
    '--no-package-lock',
    '--no-update-notifier',
    '--fetch-retries=1',
    '--fetch-retry-mintimeout=500',
    '--include=dev',
    '--registry=https://registry.npmjs.org',
    '--userconfig=' + os.devNull,
    '--globalconfig=' + path.join(dir, 'empty-global'),
    '--cache=' + path.join(dir, '.cache'),
  ]
  if (!native) args.push('--os=linux')
  try {
    await launch(
      process.execPath,
      [fs.realpathSync(npm), ...args],
      dir,
      environment(dir),
      signal,
      65000,
    ).check()
  } catch (e) {
    if (/ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|CERT_|Timed out/.test(e.message))
      throw new PreviewUnavailable(
        'Cannot reach npm. Check the connection and resume review.',
      )
    throw e
  }
  return true
}

// Vite needs an esbuild helper. Other commands run without process-fork.
// The HTTP listener is a private Unix socket. FD never follows a URL from the app.
function profile(dir, socket, vite, { exe, read = [], connect = [] }) {
  const q = JSON.stringify
  const node = q(exe)
  return `(version 1)
 (deny default)
 (allow process-exec (literal ${node}))
 ${read.map((p) => '(allow file-read* (subpath ' + q(p) + '))').join('\n')}
 ${connect.map((p) => '(allow network-outbound (remote unix-socket (literal ' + q(p) + ')))').join('\n')}
 (allow sysctl-read)
 (allow file-read-metadata)
 (allow signal (target self))
 (allow file-read* (literal ${node}) (subpath "/System/Library") (subpath "/usr/lib") (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt") (subpath "/usr/local/Cellar") (literal "/dev/urandom") (literal "/dev/random") (literal "/"))
 (allow file-read* file-write* (subpath ${q(dir)}) (literal "/dev/null"))
 ${vite ? '(allow process-fork) (allow process-exec (subpath ' + q(dir + '/node_modules/@esbuild') + '))' : ''}
 ${
   socket
     ? `(allow file-write-create (literal ${q(socket)}))
 (allow network-bind network-inbound (local unix-socket (literal ${q(socket)})))`
     : ''
 }`
}
function preload(socket) {
  // Keep normal http.createServer / Express semantics while hiding the listener
  // from other projects and the LAN, including apps that hardcode a port.
  return `import net from 'node:net';
 ${native ? '' : "process.stdin.resume();process.stdin.once('end',()=>process.exit(0));"}
 const listen=net.Server.prototype.listen
 net.Server.prototype.listen=function(...args){
 const cb=args.at(-1)
 return typeof cb==='function'?listen.call(this,${JSON.stringify(socket)},cb):listen.call(this,${JSON.stringify(socket)})
 }`
}
const staticHost = `
const fs=require('node:fs'),path=require('node:path')
const root=(process.env.FD_STATIC==='1'?['.','public']:['dist','build','out','public']).find(d=>fs.existsSync(d+'/index.html'))
if(!root)throw Error('Build must produce dist, build, out or public/index.html or provide a server entry.')
const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',woff2:'font/woff2',png:'image/png',jpg:'image/jpeg',webp:'image/webp'}
require('node:http').createServer((req,res)=>{
 try{
 const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
 const f=path.resolve(root,'.'+(p==='/'?'/index.html':p))
 if(!f.startsWith(path.resolve(root)+path.sep)||p.split('/').some(k=>k.startsWith('.')||k==='node_modules'))throw Error()
 if(root==='.'&&!/\\.(?:html?|m?js|css|woff2?|jpe?g|png|webp|svg|ico|gif|webmanifest|json)$/i.test(f))throw Error()
 const data=fs.readFileSync(f)
 res.setHeader('content-type',types[path.extname(f).slice(1)]||'application/octet-stream')
 res.end(data)
 }catch{res.writeHead(404).end()}
}).listen(3200)`

// This same bounded HTTP client also runs inside the networkless Docker fallback.
function exchange(socket, { method, url, headers, body }) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(body || '', 'base64')
    const req = http.request(
      {
        socketPath: socket,
        method,
        path: url,
        headers: {
          ...headers,
          host: 'fd-preview.invalid',
          'accept-encoding': 'identity',
          'content-length': data.length,
          connection: 'close',
        },
        agent: false,
      },
      (res) => {
        const chunks = []
        let n = 0
        res.on('data', (c) => {
          n += c.length
          if (n > 4000000) res.destroy(Error('Preview response exceeds 4 MB'))
          else chunks.push(c)
        })
        res.on('error', reject)
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('base64'),
          }),
        )
      },
    )
    req.on('error', reject)
    req.setTimeout(4000, () => req.destroy(Error('Request timed out')))
    req.end(data)
  })
}
const client =
  'const http=require("node:http");const send=' +
  exchange.toString() +
  ';send(process.argv[1],JSON.parse(require("node:fs").readFileSync(0,"utf8"))).then(r=>console.log(JSON.stringify(r)))'

async function copyTree(src, dest, signal) {
  let bytes = 0,
    count = 0
  await fsp.cp(src, dest, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter: async (file) => {
      signal.throwIfAborted()
      const st = await fsp.lstat(file)
      if (!(st.isDirectory() || st.isFile()) || (st.nlink > 1 && st.isFile()))
        throw Error('Build output must contain regular files only.')
      if ((bytes += st.size) > 300000000 || ++count > 35000)
        throw Error('Preview build is too large.')
      return true
    },
  })
}
export async function preparePreview(files, signal, phase = () => {}) {
  const root = await fsp.realpath(
    await fsp.mkdtemp(
      path.join(native ? '/private/tmp' : os.tmpdir(), 'fd-review-'),
    ),
  )
  roots.add(root)
  let stage = 'Preparing app',
    id,
    seq = 0
  const stages = []
  const update = (value) => {
    stage = value
    phase(value)
  }
  const base = path.join(root, 'source')
  const docker = (args, timeout = 15000, input) =>
    launch('docker', args, root, process.env, signal, timeout, input)
  const dispose = async () => {
    let cleanup
    if (id) {
      try {
        await launch(
          'docker',
          ['rm', '-f', id],
          root,
          process.env,
          new AbortController().signal,
          8000,
        ).check()
      } catch (e) {
        if (!/no such container/i.test(e.message)) cleanup = e
      } finally {
        containers.delete(id)
      }
    }
    await fsp.rm(root, { force: true, recursive: true, maxRetries: 3 })
    roots.delete(root)
    if (cleanup)
      throw new PreviewUnavailable(
        'Could not confirm preview cleanup for ' +
          id +
          '. Check Docker and resume review.',
      )
    if (stages.includes('Server ready')) stages.push('Server stopped')
    if (stages.some((n) => n.endsWith('services ready')))
      stages.push('Services stopped')
  }
  const task = (
    dir,
    args,
    timeout,
    {
      socket,
      env = {},
      python,
      read = [],
      connect = [],
      scope = dir,
      vite = false,
    } = {},
  ) => {
    const runtimeArgs = python
      ? ['-I', '-B', '-S', ...args]
      : ['--max-old-space-size=384', ...args]
    if (native) {
      const exe = python || process.execPath
      if (python) read = [...read, path.resolve(python, '../..')]
      return launch(
        '/usr/bin/sandbox-exec',
        [
          '-p',
          profile(scope, socket, vite, { exe, read, connect }),
          exe,
          ...runtimeArgs,
        ],
        dir,
        { ...environment(dir), ...env },
        signal,
        timeout,
      )
    }
    return docker(
      [
        'exec',
        ...(socket ? ['-i'] : []),
        '-w',
        dir,
        ...Object.entries(env).flatMap(([k, v]) => ['-e', k + '=' + v]),
        id,
        python ? 'python3' : 'node',
        ...runtimeArgs,
      ],
      timeout,
    )
  }
  try {
    update(stage)
    for (const key of Object.keys(files))
      if (!safePath(key) || key.split('/').some((x) => /^\.fd-/i.test(x)))
        throw Error('Unsafe or reserved preview file ' + key.slice(0, 120))
    const { services, database, sql } = planStack(files, detectNode)
    const pyServices = services.filter((s) => s.kind === 'python')
    const multi = services.length > 1
    const pg = database === 'postgres'
    const image = pyServices.length
      ? 'fd-local-review:node24-python312'
      : 'node:24-bookworm-slim'
    const mark = (label) => {
      if (!stages.includes(label)) stages.push(label)
    }
    const nested = (dir, service) =>
      dir + (service.dir ? '/' + service.dir : '')
    const python = pyServices.length
      ? native
        ? findPython()
        : 'python3'
      : null
    const mounts = []
    for (const svc of services) {
      svc.commands = svc.build
        ? String(svc.build)
            .split('&&')
            .map((s) => command(s, true))
        : []
      if (svc.commands.length > 3)
        throw Error('Use at most three build steps per service.')
      svc.args = svc.start ? command(svc.start, false) : ['-e', staticHost]
      if (svc.kind === 'python') svc.packages = pythonPackages(files, svc)
    }
    if (!native) {
      try {
        await docker(['image', 'inspect', image], 8000).check()
      } catch {
        signal.throwIfAborted()
        try {
          if (pyServices.length)
            await docker(
              ['build', '-t', image, '-'],
              180000,
              'FROM node:24-bookworm-slim AS runtime\nFROM python:3.12-slim-bookworm\nCOPY --from=runtime /usr/local/bin/node /usr/local/bin/node\n',
            ).check()
          else await docker(['pull', image], 180000).check()
        } catch (e) {
          throw new PreviewUnavailable(
            'Could not prepare the isolated runtime. Check Docker and internet access. ' +
              e.message,
          )
        }
      }
    }
    await fsp.mkdir(base)
    for (const svc of pyServices) {
      const folder = 'python-' + svc.name,
        dir = path.join(root, folder)
      await fsp.mkdir(dir)
      svc.lib = native ? dir : '/libs/' + folder
      if (!native)
        mounts.push(
          '--mount',
          'type=bind,src=' + dir + ',dst=' + svc.lib + ',readonly',
        )
      if (!svc.packages.length) continue
      update('Installing dependencies')
      const args = [
        '-I',
        '-m',
        'pip',
        '--isolated',
        '--disable-pip-version-check',
        'install',
        '--no-input',
        '--no-cache-dir',
        '--no-compile',
        '--only-binary=:all:',
        '--retries',
        '1',
        '--index-url=https://pypi.org/simple',
        '--target',
        native ? dir : '/libs',
        ...svc.packages,
      ]
      try {
        if (native)
          await launch(
            python,
            args,
            root,
            { ...environment(root), PIP_CONFIG_FILE: os.devNull },
            signal,
            75000,
          ).check()
        else
          await docker(
            [
              'run',
              '--rm',
              '--user',
              String(process.getuid?.() ?? 1000) +
                ':' +
                String(process.getgid?.() ?? 1000),
              '--mount',
              'type=bind,src=' + dir + ',dst=/libs',
              '--cap-drop=ALL',
              '--security-opt=no-new-privileges',
              image,
              'python3',
              ...args,
            ],
            75000,
          ).check()
      } catch (e) {
        if (
          /No module named pip|CERTIFICATE_VERIFY_FAILED|Temporary failure|Name or service not known|Failed to establish|ConnectionError|Timed out|nodename nor servname/i.test(
            e.message,
          )
        )
          throw new PreviewUnavailable(
            'Python package installer or PyPI unavailable. ' + e.message,
          )
        throw Error(svc.name + ' Python dependencies · ' + e.message)
      }
      mark('Python packages installed')
    }
    for (const dir of new Set(['', ...services.map((s) => s.dir)])) {
      const folderFiles = inFolder(files, dir),
        pkg = manifest(folderFiles)
      if (!dir && pg) {
        pkg.dependencies = {
          ...pkg.dependencies,
          '@electric-sql/pglite': '0.6.3',
          '@electric-sql/pglite-socket': '0.3.4',
        }
      }
      if (!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length)
        continue
      update('Installing dependencies')
      const tmp = await fsp.mkdtemp(path.join(root, 'npm-'))
      await install({ 'package.json': JSON.stringify(pkg) }, tmp, signal)
      await fsp.mkdir(path.join(base, dir), { recursive: true })
      await fsp.rename(
        path.join(tmp, 'node_modules'),
        path.join(base, dir, 'node_modules'),
      )
      mark('Dependencies installed')
    }
    for (const [name, text] of Object.entries(files)) {
      signal.throwIfAborted()
      const filename = path.join(base, ...name.split('/'))
      await fsp.mkdir(path.dirname(filename), { recursive: true })
      await fsp.writeFile(filename, text, { flag: 'wx' })
    }
    let source = base
    if (!native) {
      id = 'fd-preview-' + randomBytes(10).toString('hex')
      containers.add(id)
      source = '/work/source'
      try {
        await docker([
          'run',
          '-d',
          '--rm',
          '--name',
          id,
          '--network',
          'none',
          '--read-only',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '--pids-limit=80',
          '--cpus=2',
          '--memory=1g',
          '--user=1000:1000',
          '--tmpfs',
          '/work:rw,size=768m,mode=1777',
          '--tmpfs',
          '/tmp:rw,size=64m,mode=1777',
          '--mount',
          'type=bind,src=' + base + ',dst=/input,readonly',
          ...mounts,
          '-e',
          'FD_CONTAINER=1',
          '-e',
          'PORT=3200',
          '-e',
          'HOST=127.0.0.1',
          '-e',
          'NODE_ENV=test',
          image,
          'sleep',
          '540',
        ]).check()
        await docker(['exec', id, 'cp', '-R', '/input', source]).check()
      } catch (e) {
        throw new PreviewUnavailable(
          'Docker preview startup failed. ' + e.message,
        )
      }
    }
    for (const svc of services) {
      if (!svc.commands.length) continue
      update('Building app')
      for (const args of svc.commands)
        await task(nested(source, svc), args, 30000, {
          vite: args[0].includes('vite/bin'),
          scope: source,
        }).check()
      mark('Build passed')
    }
    const open = async () => {
      const index = ++seq
      const temp = native ? root : '/work'
      const dir = temp + '/test' + index
      const pgDir = temp + '/pg' + index
      const pgSocket = pgDir + '/.s.PGSQL.5432'
      const sockets = Object.fromEntries(
        services.map((svc, i) => [
          envKey(svc.name),
          temp + '/s' + index + '-' + i + '.sock',
        ]),
      )
      const peers = Object.values(sockets)
      const db = dbEnv(database, dir, pgDir)
      const jobs = new Map()
      const close = async () => {
        await Promise.all([...jobs.values()].map((j) => j.finish()))
        if (native)
          await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 })
        else if (!signal.aborted)
          await docker(['exec', id, 'rm', '-rf', dir], 5000).done
      }
      const alive = async () => {
        signal.throwIfAborted()
        for (const [name, job] of jobs)
          if (job.ended) {
            try {
              await job.check()
            } catch (e) {
              if (e instanceof PreviewUnavailable) throw e
              throw Error(name + ' · ' + e.message)
            }
            throw Error(name + ' stopped unexpectedly')
          }
      }
      const send = async (socket, options) => {
        await alive()
        if (native) {
          const stat = await fsp.lstat(socket)
          if (!stat.isSocket()) throw Error('Invalid preview listener')
          return exchange(socket, options)
        }
        const data = await docker(
          ['exec', '-i', id, 'node', '-e', client, socket],
          5000,
          JSON.stringify(options),
        ).check()
        return JSON.parse(data)
      }
      const ready = async (name, probe) => {
        const end = Date.now() + 12000
        let reason = 'No response'
        do {
          await alive()
          try {
            if (await probe()) return
          } catch (e) {
            reason = e.message
          }
          await wait(100, undefined, { signal })
        } while (Date.now() < end)
        const detail = jobs.get(name)?.diagnostic().slice(-350)
        throw Error(
          name + ' not ready. ' + reason + (detail ? ' · ' + detail : ''),
        )
      }
      try {
        update(
          database !== 'none'
            ? 'Preparing database'
            : multi
              ? 'Starting services'
              : 'Starting server',
        )
        if (native) await copyTree(source, dir, signal)
        else await docker(['exec', id, 'cp', '-R', source, dir]).check()
        if (database !== 'none') {
          if (pg) {
            if (native) await fsp.mkdir(pgDir)
            else await docker(['exec', id, 'mkdir', pgDir]).check()
          }
          const init = task(dir, ['-e', databaseRunner], pg ? 145000 : 10000, {
            socket: pg ? pgSocket : null,
            env: { ...db, FD_SQL: JSON.stringify(sql) },
          })
          if (pg) {
            jobs.set('PostgreSQL', init)
            await ready('PostgreSQL', async () =>
              native
                ? (await fsp.lstat(pgSocket)).isSocket()
                : (await docker(['exec', id, 'test', '-S', pgSocket]).done)
                    .code === 0,
            )
            mark('PostgreSQL ready')
          } else {
            await init.check()
            mark('SQLite ready')
          }
          if (sql.length) mark('SQL setup passed')
        }
        if (database !== 'none')
          update(multi ? 'Starting services' : 'Starting server')
        for (const svc of services) {
          const socket = sockets[envKey(svc.name)]
          const py = svc.kind === 'python'
          const env = {
            ...db,
            ...sockets,
            FD_LISTENER: socket,
            FD_SERVICE: svc.name,
            FD_PREFIX: svc.prefix,
          }
          if (py) env.FD_PACKAGES = svc.lib
          if (svc.kind === 'static' && !svc.build) env.FD_STATIC = '1'
          const inject =
            'data:text/javascript;base64,' +
            Buffer.from(preload(socket)).toString('base64')
          const args = py
            ? ['-c', pythonRunner, svc.entry]
            : ['--import', inject, ...svc.args]
          const proc = task(nested(dir, svc), args, 145000, {
            scope: dir,
            env,
            socket,
            python: py ? python : null,
            read: py ? [svc.lib] : [],
            connect: [
              ...peers.filter((p) => p !== socket),
              ...(pg ? [pgSocket] : []),
            ],
          })
          jobs.set(svc.name, proc)
        }
        for (const svc of services) {
          const url = svc.health || '/'
          await ready(svc.name, async () => {
            const r = await send(sockets[envKey(svc.name)], {
              url,
              method: 'GET',
              headers: { accept: 'text/html' },
            })
            if (
              (r.status >= 200 && r.status < 400) ||
              (!svc.health &&
                svc.prefix !== '/' &&
                [401, 403, 404, 405].includes(r.status))
            )
              return true
            throw Error('GET ' + url + ' returned HTTP ' + r.status)
          })
        }
        if (pyServices.length) mark('Python ready')
        mark(multi ? services.length + ' services ready' : 'Server ready')
        const routes = [...services].sort(
          (a, b) => b.prefix.length - a.prefix.length,
        )
        const request = async (opts) => {
          const pathname = opts.url.split('?')[0]
          const svc = routes.find(
            (s) =>
              s.prefix === '/' ||
              s.prefix === pathname ||
              pathname.startsWith(s.prefix + '/'),
          )
          const result = await send(sockets[envKey(svc.name)], opts)
          if (result.status >= 500) {
            const detail = jobs.get(svc.name).diagnostic().slice(-190)
            throw Error(
              svc.name +
                ' · ' +
                opts.method +
                ' ' +
                pathname +
                ' returned HTTP ' +
                result.status +
                (detail ? ' · ' + detail : ''),
            )
          }
          return result
        }
        update('Browser tests')
        return { request, close, alive }
      } catch (e) {
        await close()
        throw e
      }
    }
    const inventory = services.map(({ name, prefix, kind }) => ({
      name,
      prefix,
      kind,
    }))
    return {
      open,
      dispose,
      stages,
      inventory,
      database,
      get stage() {
        return stage
      },
    }
  } catch (e) {
    await dispose()
    signal.throwIfAborted()
    e.stage = stage
    e.stages = stages
    throw e
  }
}

const pythonRunner = fs.readFileSync(
  new URL('./python-preview.py', import.meta.url),
  'utf8',
)
function findPython() {
  const paths = [
    ...['3.12', '3.13', '3.11', '3.14', '3.15'].flatMap((v) => [
      path.join(
        os.homedir(),
        '.local/share/uv/python/cpython-' +
          v +
          '-macos-' +
          (process.arch === 'arm64' ? 'aarch64' : 'x86_64') +
          '-none/bin/python3',
      ),
      '/opt/homebrew/opt/python@' + v + '/bin/python3',
      '/usr/local/opt/python@' + v + '/bin/python3',
      '/Library/Frameworks/Python.framework/Versions/' + v + '/bin/python3',
    ]),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/Library/Developer/CommandLineTools/usr/bin/python3',
  ]
  for (const p of paths) if (fs.existsSync(p)) return fs.realpathSync(p)
  throw new PreviewUnavailable(
    'No supported Python interpreter found. Install Python 3 with pip and resume review.',
  )
}
