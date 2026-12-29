// Declarative HTTP services only. Neither a Compose file nor a project-supplied
// shell command is ever executed by the coordinator.
const pythonEntries = [
  'app.py',
  'main.py',
  'api.py',
  'server.py',
  'wsgi.py',
  'asgi.py',
]
const folders =
  /^(frontend|web|client|backend|api|services\/[a-zA-Z][\w-]{0,23})\//
export function inFolder(files, dir) {
  if (!dir) return files
  return Object.fromEntries(
    Object.entries(files)
      .filter(([k]) => k.startsWith(dir + '/'))
      .map(([k, v]) => [k.slice(dir.length + 1), v]),
  )
}
function pythonEntry(files) {
  return (
    pythonEntries.find(
      (k) =>
        Object.hasOwn(files, k) &&
        (/(?:\bflask\b|fastapi|starlette|\bdjango\b|\buvicorn\b|wsgiref|http\.server|^\s*(?:async\s+)?def\s+(?:app|application|create_app)\b|^\s*(?:app|application)\s*=)/im.test(
          files[k],
        ) ||
          /flask|fastapi|django/i.test(files['requirements.txt'])),
    ) ||
    Object.keys(files).find(
      (k) => /^[a-zA-Z_]\w*\/wsgi\.py$/.test(k) && !folders.test(k),
    )
  )
}
export function hasServices(files) {
  if (Object.hasOwn(files, 'fd.services.json') || pythonEntry(files))
    return true
  return Object.keys(files).some(
    (k) =>
      folders.test(k) &&
      /\/(package\.json|server\.[cm]?js|app\.py|api\.py|main\.py|server\.py|wsgi\.py|asgi\.py)$/.test(
        k,
      ),
  )
}
const validDir = (s) =>
  typeof s === 'string' &&
  (!s || /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+){0,4}$/.test(s))
function describe(files, dir, entry, detectNode) {
  if (!validDir(dir))
    throw Error('Service directory must be inside this project.')
  const local = inFolder(files, dir)
  const node = detectNode(local)
  const py = entry?.endsWith('.py') ? entry : !entry && pythonEntry(local)
  if (py) {
    if (
      !/^(?:[a-zA-Z_]\w*\/)*[a-zA-Z_]\w*\.py$/.test(py) ||
      !Object.hasOwn(local, py)
    )
      throw Error('Missing or invalid Python entry ' + py)
    return { dir, kind: 'python', entry: py }
  }
  if (entry === 'static' || entry === 'index.html')
    return { dir, kind: 'static', build: node?.build }
  if (entry && entry !== 'node')
    return { dir, kind: 'node', start: 'node ' + entry, build: node?.build }
  if (node) return { dir, kind: node.start ? 'node' : 'static', ...node }
  if (!entry && local['index.html']) return { dir, kind: 'static' }
  throw Error(
    'No supported app entry in ' +
      (dir || 'project root') +
      '. Use server.mjs, app.py or a web build.',
  )
}
function automatic(files, detectNode) {
  const result = []
  const dirs = [
    ...new Set(
      Object.keys(files)
        .map((k) => k.match(folders)?.[1])
        .filter(Boolean),
    ),
  ].sort()
  for (const dir of dirs) {
    const local = inFolder(files, dir)
    if (!pythonEntry(local) && !detectNode(local) && !local['index.html'])
      continue
    const name = /^(web|frontend|client)$/.test(dir)
      ? 'web'
      : dir === 'backend'
        ? 'api'
        : dir.split('/').pop().toLowerCase()
    result.push({ name, ...describe(files, dir, null, detectNode) })
  }
  const py = pythonEntry(files),
    node = detectNode(files)
  const hasWeb = result.some((x) => x.name === 'web')
  const rootWeb =
    node ||
    (files['index.html'] &&
      (!py || !/(?:route|get)\(\s*['"]\/['"]/.test(files[py])))
  if (rootWeb && !hasWeb)
    result.push({
      name: 'web',
      ...describe(files, '', node ? 'node' : 'static', detectNode),
    })
  if (py)
    result.push({
      name: result.some((x) => x.name === 'web') ? 'api' : 'web',
      ...describe(files, '', py, detectNode),
    })
  if (
    !result.length ||
    (result.length === 1 &&
      result[0].kind === 'static' &&
      !result[0].build &&
      !result[0].dir)
  )
    throw Error(
      'No supported app entry. Provide a Node or Python server or a build.',
    )
  if (result.length === 1) result[0].name = 'web'
  return result.map((s) => ({
    ...s,
    prefix: s.name === 'web' ? '/' : '/' + s.name,
  }))
}
export function planStack(files, detectNode) {
  const config = Object.hasOwn(files, 'fd.services.json')
    ? JSON.parse(files['fd.services.json'])
    : {}
  if (!config || Array.isArray(config) || typeof config !== 'object')
    throw Error('Expected an object in fd.services.json.')
  let services
  if (config.services !== undefined) {
    if (!Array.isArray(config.services))
      throw Error('Expected a list of services.')
    services = config.services.map((s) => {
      if (!s || typeof s.entry !== 'string' || !s.entry)
        throw Error('Each service needs an entry.')
      return {
        ...describe(files, s.dir ?? '', s.entry, detectNode),
        name: s.name,
        prefix: s.prefix,
        health: s.health,
      }
    })
  } else services = automatic(files, detectNode)
  if (!services.length || services.length > 4)
    throw Error('Use 1–4 HTTP services.')
  const names = new Set(),
    prefixes = new Set()
  for (const s of services) {
    if (
      typeof s.name !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,23}$/.test(s.name) ||
      names.has(envKey(s.name))
    )
      throw Error('Use unique lowercase service names.')
    if (
      typeof s.prefix !== 'string' ||
      !/^\/(?:[\w-]+(?:\/[\w-]+)*)?$/.test(s.prefix) ||
      prefixes.has(s.prefix)
    )
      throw Error('Use distinct service path prefixes including / for the UI.')
    if (
      s.health !== undefined &&
      (typeof s.health !== 'string' ||
        !/^\/[a-z0-9_\/-]{0,100}$/i.test(s.health) ||
        s.health.includes('//'))
    )
      throw Error('Provide a local HTTP health path.')
    names.add(envKey(s.name))
    prefixes.add(s.prefix)
  }
  if (!prefixes.has('/')) throw Error('A web service must serve /.')
  const dirs = new Set(['', ...services.map((s) => s.dir)])
  const sql = []
  for (const dir of dirs) {
    const local = inFolder(files, dir)
    for (const name of [
      'schema.sql',
      ...Object.keys(local)
        .filter((k) => /^migrations\/[a-zA-Z0-9_.-]+\.sql$/i.test(k))
        .sort(),
      'seed.sql',
    ]) {
      if (Object.hasOwn(local, name)) sql.push((dir ? dir + '/' : '') + name)
    }
  }
  const sources = Object.entries(files)
    .filter(([k]) =>
      /\.(?:py|[cm]?js)$|(?:requirements\.txt|package\.json)$/.test(k),
    )
    .map(([, v]) => v)
    .join('\n')
  const database =
    config.database ??
    (/\b(?:psycopg2?|pg8000|postgresql)\b|['"]pg['"]/.test(sources)
      ? 'postgres'
      : sql.length || /sqlite3?|FD_DB_PATH|DATABASE_URL/.test(sources)
        ? 'sqlite'
        : 'none')
  if (!['postgres', 'sqlite', 'none'].includes(database))
    throw Error('Choose sqlite, postgres or none for the preview database.')
  if (sql.length > 50) throw Error('Use at most 50 SQL setup files.')
  return {
    services: services.sort(
      (a, b) => Number(a.prefix === '/') - Number(b.prefix === '/'),
    ),
    database,
    sql,
  }
}
export function envKey(name) {
  return 'FD_' + name.replaceAll('-', '_').toUpperCase() + '_SOCKET'
}
export function pythonPackages(files, service) {
  const local = inFolder(files, service.dir)
  const requirements = (
    local['requirements.txt'] ??
    files['requirements.txt'] ??
    ''
  )
    .split(/\r?\n/)
    .map((s) => s.split('#')[0].trim())
    .filter(Boolean)
  const valid =
    /^[A-Za-z0-9][\w.-]*(?:\[[\w.-]+(?:,[\w.-]+)*\])?(?:\s*(?:==|!=|>=|<=|~=|>|<)\s*[A-Za-z0-9.*+_-]+(?:\s*,\s*(?:==|!=|>=|<=|~=|>|<)\s*[A-Za-z0-9.*+_-]+)*)?$/
  if (
    requirements.length > 60 ||
    requirements.some((x) => x.length > 140 || !valid.test(x))
  )
    throw Error(
      'Use public Python package names and version constraints in requirements.txt. Installer flags, URLs, paths and source builds are disabled.',
    )
  const add = (name) => {
    if (
      !requirements.some(
        (x) => x.match(/^[\w.-]+/)[0].toLowerCase() === name.split('[')[0],
      )
    )
      requirements.push(name)
  }
  const code = local[service.entry]
  for (const [i, spec] of requirements.entries()) {
    if (/^psycopg(?:$|[<>=!~\s])/i.test(spec))
      requirements[i] = spec.replace(/^psycopg/i, 'psycopg[binary]')
  }
  for (const name of [
    'flask',
    'fastapi',
    'starlette',
    'django',
    'psycopg',
    'pg8000',
  ]) {
    if (
      new RegExp(
        '(?:from\\s+|import\\s+(?:[a-zA-Z_][\\w.]*(?:\\s+as\\s+\\w+)?\\s*,\\s*)*)' +
          name +
          '\\b',
      ).test(code)
    )
      add(name === 'psycopg' ? 'psycopg[binary]' : name)
  }
  if (
    /fastapi|starlette|uvicorn|\basgi\b|async def (app|application)\b/i.test(
      code,
    ) ||
    requirements.some((x) => /^(fastapi|starlette)\b/i.test(x))
  )
    add('uvicorn')
  return requirements
}
export function dbEnv(type, dir, pgDir) {
  const file = dir + '/.fd-data/test.sqlite'
  if (type === 'sqlite')
    return { FD_DB_PATH: file, DATABASE_URL: 'sqlite:///' + file }
  if (type === 'postgres')
    return {
      PGHOST: pgDir,
      PGPORT: '5432',
      PGUSER: 'postgres',
      PGDATABASE: 'postgres',
      PGSSLMODE: 'disable',
      DATABASE_URL:
        'postgresql://postgres@localhost:5432/postgres?host=' +
        encodeURIComponent(pgDir) +
        '&sslmode=disable',
    }
  return {}
}
export const databaseRunner = `
const fs=require('node:fs')
const path=require('node:path')
async function init(){
const pg=!!process.env.PGHOST
let db
if(pg){
 const {PGlite}=require('@electric-sql/pglite')
 db=await PGlite.create()
}else {
 const {DatabaseSync}=require('node:sqlite')
 fs.mkdirSync(path.dirname(process.env.FD_DB_PATH))
 db=new DatabaseSync(process.env.FD_DB_PATH)
}
for(const file of JSON.parse(process.env.FD_SQL)){
 try{await db.exec(fs.readFileSync(file,'utf8'))}catch(e){console.error(file+' · '+e.message);process.exit(1)}
}
if(!pg){db.close();return}
const {PGLiteSocketServer}=require('@electric-sql/pglite-socket')
const dbServer=new PGLiteSocketServer({db,path:process.env.PGHOST+'/.s.PGSQL.5432',maxConnections:8})
await dbServer.start()
if(process.env.FD_CONTAINER){process.stdin.resume();process.stdin.on('end',()=>process.exit(0))}
}
init().catch(e=>{console.error(e.message);process.exit(1)})
`
