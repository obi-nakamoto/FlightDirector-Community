// Machine-local helpers. Never put device codes, tool output or SSH information
// in a project, activity feed, diagnostic, model prompt or workspace backup.
import { spawn, execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { gameBin, needsAppleTools } from './setup.mjs'
import { promisify } from 'node:util'
import os from 'node:os'
const execute = promisify(execFile)
const fail = message => {throw Error(message)}
const missing = 'Install GitHub CLI on this computer, reopen Flight Director and try again.'
const retry = 'Sign-in stopped. Check your connection and choose Sign in with GitHub again.'
const loginEnv = () => {
  const env = {...process.env, GH_NO_UPDATE_NOTIFIER:'1', GH_PROMPT_DISABLED:'1', NO_COLOR:'1'}
  for (const k of ['GH_TOKEN','GITHUB_TOKEN','GH_HOST','GH_DEBUG','GH_FORCE_TTY',
    'GH_REPO','GH_BROWSER','BROWSER']) delete env[k]
  return env
}

// One short-lived flow per coordinator. Only send the user-facing device
// code, never the child process's free-form output or the resulting token.
export function signInFlow(launch = spawn, firstCodeMs = 20000, approvalMs = 300000) {
  let attempt
  return async function step(b) {
    if (b.op !== 'loginStart') {
      if (!attempt || attempt.id !== b.id) fail(retry)
      const a = attempt
      if (b.op === 'loginCancel') {
        a.child?.kill()
        clearTimeout(a.timer)
        attempt = null
        return {}
      }
      if (a.error || a.done) {
        clearTimeout(a.timer)
        attempt = null
        if (a.error) fail(a.error)
        return {done:true}
      }
      return {code:a.code}
    }
    if (b.approved !== true) fail('Confirm sign-in on this computer first.')
    if (attempt && !attempt.error && !attempt.done) fail('Finish the sign-in already open or wait for it to expire.')
    const a = attempt = { id:randomUUID() }
    try {
      const child = a.child = launch('gh', ['auth','login','--hostname','github.com','--web',
        '--git-protocol','https','--skip-ssh-key','--clipboard=false'],{env:loginEnv(),windowsHide:true,
        cwd:os.homedir(),stdio:['ignore','pipe','pipe']})
      // No terminal input or automatic changes to the user's Git credential helper.
      const stop = message => {
        if (attempt !== a || a.done || a.error) return
        clearTimeout(a.timer)
        a.error = message
        a.code = undefined
        child.kill()
      }
      a.timer = setTimeout(()=>stop('No code arrived from GitHub. Check your internet connection, then choose Sign in with GitHub again.'),firstCodeMs).unref()
      // The two pipes can interleave. Keep only a short prefix across chunks on each.
      for (const stream of [child.stdout,child.stderr]) {
        let buffer = ''
        stream.on('data',data=>{
          if (attempt !== a || a.done || a.error) return
          const text=(buffer+data).replace(/\x1B\[[0-9;]*m/g,'')
          buffer=text.slice(-512)
          if (/must be your git credential helper|set up gh as your git credential helper|how would you like to proceed\?/i.test(text))
            return stop('GitHub asked to change how Git signs in. FD stopped without answering. Reopen the latest Flight Director or use an existing GitHub CLI sign-in.')
          if (/unknown flag: --clipboard/i.test(text))
            return stop('This GitHub CLI is too old. Update it at cli.github.com or reopen the latest Mac app.')
          if (a.code) return
          const match=text.match(/\bone-time code(?:\s*:\s*|\s*\(\s*)([A-Z0-9]{4}-[A-Z0-9]{4})(?=[\s)]|$)/i)
          if (!match) return
          a.code=match[1].toUpperCase()
          buffer=''
          clearTimeout(a.timer)
          a.timer=setTimeout(()=>stop('This code expired. Choose Sign in with GitHub for a new code.'),approvalMs).unref()
        })
      }
      child.once('error',err => {
        clearTimeout(a.timer)
        a.error=err.code==='ENOENT'?missing:retry
      })
      child.once('close',code=>{
        clearTimeout(a.timer)
        a.done=true
        if (!a.error && (code!==0 || !a.code)) a.error=retry
        a.code=undefined
      })
      return {id:a.id}
    } catch {
      attempt=null
      fail(missing)
    }
  }
}

// Consult the deployment profile provisioned outside FD. No web input can
// choose an SSH destination, user, port, key, command or forwarded service.
import {fingerprint,localSigner} from './access.mjs'
const alias='fd-demo'
const hostsFile=()=>path.join(os.homedir(),'.ssh','fd_demo_known_hosts')
const site='game.invalid'
function boundHost(){
  const file=hostsFile(),s=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!s)return
  if(fs.realpathSync(file)!==file||!s.isFile()||s.size>16384||s.nlink!==1||s.mode&0o022)fail('Ask the Mac owner to check the dedicated server identity file.')
  const text=fs.readFileSync(file,'utf8').trim(),prefix='[game.invalid]:2222 '
  if(text.startsWith(prefix)&&text.split(/\s/).length===3){
    const key=text.slice(prefix.length)
    return {server:fingerprint(key),device:fingerprint(localSigner().key('fd_demo'))}
  }
}
export function pinGameServer(b){
  if(process.platform!=='darwin')fail('Set up the game connection on a Mac.')
  const key=b.pin
  const server=fingerprint(key),device=fingerprint(localSigner().key('fd_demo'))
  if(key===localSigner().key('fd_demo'))fail('Ask for the server public key, not the key on your Mac.')
  if(b.op==='savePin'){
    if(!b.approved||server!==b.server||device!==b.device)fail('Check both fingerprints again.')
    const dir=path.dirname(hostsFile()),st=fs.lstatSync(dir)
    if(fs.realpathSync(dir)!==dir||st.uid!==process.getuid()||st.mode&0o022)fail('Ask the Mac owner to check the key folder.')
    try{fs.writeFileSync(hostsFile(),'[game.invalid]:2222 '+key+'\n',{flag:'wx',mode:0o600})}
    catch{fail('Could not save. A saved server identity must be checked by the administrator before replacement.')}
  }
  return {server,device}
}
const flags=['-T','-oBatchMode=yes','-oStrictHostKeyChecking=yes',
  '-oForwardAgent=no','-oForwardX11=no','-oClearAllForwardings=yes',
  '-oControlPath=none','-oConnectTimeout=15','-oServerAliveInterval=20',
  '-oServerAliveCountMax=3','-oUpdateHostKeys=no','-oGlobalKnownHostsFile=none',
  '-oHostKeyAlgorithms=ssh-ed25519','-oPreferredAuthentications=publickey',
  '-oPermitLocalCommand=no','-oProxyCommand=none','-oCanonicalizeHostname=no']
// Pin the resolved address and ignore later SSH config changes for both commands.
export function gameConnection(profile){
  if(!profile || profile.port!==2222 || profile.user!==alias || typeof profile.host!=='string' ||
      profile.host===alias || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(profile.host))
    throw Error('Review the saved server address again.')
  return [...flags,'-F',process.platform==='win32'?'NUL':'/dev/null',
    '-oIdentityAgent=none','-oHostName='+profile.host,'-p','2222','-l',alias,'-oIdentitiesOnly=yes',
    '-i',os.homedir()+'/.ssh/fd_demo','-oUserKnownHostsFile=~/.ssh/fd_demo_known_hosts',
    '--',alias]
}
const setup='Ask your server administrator to enroll this computer for Demo with its own key and a verified server identity. Then try again.'
export async function checkServer(test, run=execute) {
  const opts={cwd:os.homedir(),timeout:20000,maxBuffer:65536,windowsHide:true,
    env:{PATH:process.env.PATH,HOME:os.homedir(),SSH_AUTH_SOCK:process.env.SSH_AUTH_SOCK,LC_ALL:'C'}}
  try {
    const bound=run===execute&&boundHost()
    if(bound){
      const profile={host:site,port:2222,user:alias,...bound}
      if(!test)return profile
      if(test.host!==site||test.port!==2222||test.user!==alias||test.server!==bound.server||test.device!==bound.device)
        return {issue:'Device or server identity changed. Reopen Publish and check both fingerprints.'}
      const reply=await run('ssh',[...gameConnection(profile),'fd-demo-check'],opts)
      if(!/^FD_READY\r?\n?$/.test(reply.stdout))return {issue:'Waiting for the server to confirm readiness.'}
      return {...profile,ready:true}
    }
    const result=await run('ssh',['-G',...flags,'--',alias],opts)
    const get=key=>result.stdout.split('\n').filter(x=>x.startsWith(key+' ')).map(x=>x.slice(key.length+1).trim())
    const [host]=get('hostname'),[pins]=get('userknownhostsfile')
    const matches=(value,name)=>['~/.ssh/'+name,os.homedir()+'/.ssh/'+name].includes(value)
    if (!host || host===alias || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host) ||
        get('port')[0]!=='2222' || get('user')[0]!==alias ||
        !matches(pins,'fd_demo_known_hosts') || !matches(get('identityfile')[0],'fd_demo') ||
        !['yes','true'].includes(get('identitiesonly')[0]) ||
        get('identityfile').length!==1) return {issue:setup}
    const profile={host,port:2222,user:alias}
    if(!test) return profile
    if(test.host!==host || test.port!==2222 || test.user!==alias)
      return {issue:'The saved server changed. Reopen Website or game and check the new address.'}
    const reply=await run('ssh',[...gameConnection(profile),'fd-demo-check'],opts)
    if(reply.stdout.trim()!=='FD_READY') return {issue:'The server did not confirm it is ready. Ask the administrator to check the game service and receiver.'}
    return {...profile,ready:true}
  } catch(err) {
    if(err.code==='ENOENT') return {issue:'OpenSSH is missing. Ask the computer administrator to install it and enroll this device.'}
    if(/host key|identification has changed|known_hosts/i.test(err.stderr||''))
      return {issue:'The server identity could not be verified. Stop and check the fingerprint with your administrator. Do not remove the saved key.'}
    if(/permission denied/i.test(err.stderr||'')) return {issue:'This computer was not recognized. '+setup}
    return {issue:'Could not reach the game service. Check your network and have the administrator check the saved address, port and receiver.'}
  }
}

export function publishTools(engine, {login=signInFlow(),probe=checkServer}={}) {
  return async b=>{
    if(engine.ownerReviewOnly) fail('Use your regular workspace for publishing.')
    const s=engine.s
    if(['loginStart','loginStatus','loginCancel'].includes(b.op)){
      if(s.github && b.op!=='loginCancel') fail('Already connected. Reopen GitHub to see the account.')
      return login(b)
    }
    if(!['previewPin','savePin','serverProfile','serverCheck'].includes(b.op)) fail('Choose a publishing option.')
    function project(){
      const p=s.projects.find(x=>x.id===b.project)
      const g=p?.github,r=s.github?.repos.find(x=>x.id===g?.id)
      if(!g || p.self || p.improvement || p.shelved || p.auditOnly ||
        g.account!==s.github?.account.id || !r?.private || r.locked ||
        g.id!==990000000000003 || g.name!=='fd-example/demo-game' || g.branch!=='main' || g.name!==r.name)
        fail('Use the original Demo project and its connected private repository.')
      return p
    }
    const p=project(),link=s.github
    if(['previewPin','savePin'].includes(b.op))return pinGameServer(b)
    const test=b.op==='serverCheck'
    if(test && (b.approved!==true || !b.profile)) fail('Check the destination before testing.')
    const result=await probe(test?b.profile:null)
    if(project()!==p || link!==s.github) fail('Project changed. Open Publish again.')
    return result
  }
}

// Original 1.0.25 receiver text for the existing administrator view.
export const gameHelper = String.raw`#!/usr/bin/python3 -I
"""Fixed receiver for an existing Demo installation. Install root-owned, mode 0755."""
import fcntl, hashlib, io, os, re, shutil, signal, subprocess, sys, tarfile, tempfile, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler

BASE = Path('/opt/demo-game')
STATE = Path('/var/lib/demo-game')
BACKUPS = Path('/var/backups/fd-demo')
SERVICE = '/usr/bin/systemctl'
SITES = ('http://127.0.0.1:8080', 'https://game.invalid')

def need(ok):
    if not ok:
        raise ValueError('Release check failed')

def service(action):
    subprocess.run([SERVICE, action, 'demo-game.service'], check=True, timeout=60,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Unexpected redirect')

def healthy(page):
    client = build_opener(ProxyHandler({}), Direct())
    for site in SITES:
        for attempt in range(8):
            try:
                with client.open(site+'/health', timeout=5) as res:
                    need(res.status == 200 and res.read(64).strip()==b'OK')
                with client.open(site+'/', timeout=5) as res:
                    need(res.status == 200 and res.read(len(page)+1)==page)
                break
            except Exception:
                if attempt == 7:
                    raise
                time.sleep(1)

def unpack(payload, directory):
    seen, total = set(), 0
    required = {'dist/index.html','package.json','server.js','accounts.js','payments.js',
                'node_modules/ws/package.json','node_modules/stripe/package.json',
                'src/core.js','src/rules.js','src/skate.js','src/race.js','src/surf.js'}
    with tarfile.open(fileobj=io.BytesIO(payload), mode='r:gz') as archive:
        for member in archive:
            name = member.name
            need(re.fullmatch(r'[a-zA-Z0-9_@./-]{1,240}', name))
            need(all(part and not part.startswith('.') for part in name.split('/')))
            need(name in required or name=='scripts/install.sh' or
                 name.startswith(('dist/','node_modules/ws/','node_modules/stripe/')) or
                 (member.isdir() and name in ('dist','node_modules/ws','node_modules/stripe')))
            need(len(seen)<20000 and name not in seen and not member.issparse())
            seen.add(name)
            total += member.size
            need(0 <= member.size and total <= 512*1024*1024)
            dest = directory/name
            if member.isdir():
                dest.mkdir(parents=True, exist_ok=True)
                continue
            need(member.isfile())
            if name=='scripts/install.sh':
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(member) as source, dest.open('xb') as output:
                shutil.copyfileobj(source, output)
    need(all((directory/name).is_file() for name in required))

def install(revision, digest, payload):
    need(re.fullmatch('[a-f0-9]{40}',revision) and hashlib.sha256(payload).hexdigest()==digest)
    releases = BASE/'releases'
    current = BASE/'current'
    previous = current.resolve(strict=True)
    need(releases.resolve()==releases and current.is_symlink() and previous.parent==releases)
    need(STATE.is_dir() and (previous/'dist/index.html').is_file())
    BACKUPS.mkdir(mode=0o700,parents=True,exist_ok=True)
    need(BACKUPS.resolve()==BACKUPS and BACKUPS.stat().st_mode & 0o077 == 0)
    with (BACKUPS/'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
        need(current.resolve()==previous)
        release = releases/('fd-'+revision)
        release.mkdir(mode=0o755)
        unpack(payload, release)
        backup = BACKUPS/revision
        backup.mkdir(mode=0o700)
        (backup/'previous').write_text(str(previous))
        (backup/'sha256').write_text(digest)
        def activate(target):
            link = BASE/('.next-'+revision)
            link.symlink_to(target)
            os.replace(link,current)
        service('is-active')
        try:
            service('stop')
            shutil.copytree(STATE, backup/'state', symlinks=True)
            need(current.resolve()==previous)
            activate(release)
            service('start')
            service('is-active')
            healthy((release/'dist/index.html').read_bytes())
        except BaseException:
            if current.resolve()==release:
                activate(previous)
            service('restart')
            healthy((previous/'dist/index.html').read_bytes())
            raise

if __name__=='__main__':
    os.umask(0o022)
    need(os.geteuid()==0 and len(sys.argv)==3)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    data=sys.stdin.buffer.read(128*1024*1024+1)
    need(0<len(data)<=128*1024*1024)
    install(sys.argv[1],sys.argv[2],data)
    print('FD_OK',sys.argv[1],sys.argv[2])
`

import fs from 'node:fs'
import path from 'node:path'
export function gameTools({nameOK,sha,fileName,gameRepo,gameHash,gameAlias}){
function runGame(step, exe, args, cwd, env, input) {
  return new Promise((resolve, reject) => {
    const proc = execFile(exe, args, {
      cwd, env, timeout:600000, maxBuffer:4*1024*1024, windowsHide:true,
    }, (err, result) => {
      if (err) return reject(Error(step + ' failed. ' +
        (err.code === 'ENOENT' ? 'Install ' + exe + ' first.' :
          'Check the tools, access and reviewed version before trying again.')))
      resolve(result.trim())
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(input)
  })
}

async function checkoutTracked(root,{repo,commit,tree}) {
    if (!nameOK(repo.name) || !sha(commit) || !sha(tree)) fail('Invalid checkout.')
    if(needsAppleTools())fail('Go to GitHub & server settings and choose Get full project, then Install Git with Apple and Check again.')
    const app = path.join(root, 'app')
    const env = { PATH:process.env.PATH, HOME:os.homedir(), TMPDIR:root, LANG:'en_US.UTF-8',
      GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null', GIT_TERMINAL_PROMPT:'0',
      GH_CONFIG_DIR:process.env.GH_CONFIG_DIR || path.join(os.homedir(),'.config','gh'),
      GH_PROMPT_DISABLED:'1', GH_NO_UPDATE_NOTIFIER:'1' }
    const git = (...args) => runGame('Getting the exact project files', 'git',
      ['-c','core.hooksPath=/dev/null','-c','credential.helper=!gh auth git-credential','-c','credential.helper=osxkeychain',...args],
      root, env)
    await git('init','--bare','--quiet')
    await git('fetch','--quiet','--depth=1','--no-tags',
      'https://github.com/'+repo.name+'.git',commit)
    if (await git('rev-parse','FETCH_HEAD') !== commit ||
        await git('rev-parse','FETCH_HEAD^{tree}') !== tree)
      fail('The downloaded revision does not match the selected files.')
    const listing = await git('ls-tree','-rzl',commit)
    let size = 0
    const names = new Set()
    for (const row of listing.split('\0').filter(Boolean)) {
      const m = /^100(?:644|755) blob [a-f0-9]{40} +(\d+)\t([\w. @/-]+)$/.exec(row)
      if (!m || (size += Number(m[1])) > 512*1024*1024 || names.size >= 40000 ||
          names.has(m[2].toLowerCase()) ||
          /(^|\/)(?:\.(?!gitignore$|github\/|editorconfig$)|node_modules\/|dist\/|data\/)|\.(?:sqlite3?|db|pem|key)$/i.test(m[2]))
        fail('Unsupported file, link, private data path or oversized checkout.')
      fileName(m[2].replace(/[ @]/g,'_'))
      names.add(m[2].toLowerCase())
    }
    fs.mkdirSync(app)
    await git('--work-tree='+app,'checkout','--force',commit,'--','.')
    return app
}
async function buildGame({repo, commit, tree,preview,overlay={}}) {
  if (!gameRepo(repo) || !sha(commit) || !sha(tree)) fail('Unknown game revision.')
  if (process.platform !== 'darwin')
    fail('This build profile needs a Mac with Git, GitHub CLI, Node 24 and npm.')
  const root = fs.realpathSync(fs.mkdtempSync('/private/tmp/fd-game-'))
  let retained=false
  try {
    const app = await checkoutTracked(root,{repo,commit,tree})
    for(const [name,text] of Object.entries(overlay)){
      fileName(name)
      const dest=path.join(app,name)
      if(!dest.startsWith(app+path.sep)||typeof text!=='string'||name.startsWith('.')||name.includes('/.'))
        fail('Unsupported preview file.')
      const exists=fs.existsSync(dest)
      if(exists&&fs.readFileSync(dest).equals(Buffer.from(text)))continue
      if(!preview||!/^src\/[\w./-]+\.(?:[cm]?js|css)$/.test(name))
        fail('Only changes to game source can be played before sharing. Send other changes for review and test the exact GitHub version.')
      fs.mkdirSync(path.dirname(dest),{recursive:true})
      fs.writeFileSync(dest,text)
    }
    const locked = JSON.parse(fs.readFileSync(path.join(app,'package-lock.json')))
    if (locked.name !== 'demo-game' || locked.lockfileVersion !== 3 ||
        !Object.entries(locked.packages).every(([name,p]) => !name ||
          (name.startsWith('node_modules/') && !p.link && /^sha512-/.test(p.integrity) &&
           /^https:\/\/registry\.npmjs\.org\//.test(p.resolved))))
      fail('Check the game dependency list and lockfile.')
    const managedBin=gameBin()
    const tools = {PATH:managedBin?managedBin+':/usr/bin:/bin':process.env.PATH, HOME:root, TMPDIR:root, CI:'1', LANG:'en_US.UTF-8',
      npm_config_audit:'false', npm_config_fund:'false', npm_config_update_notifier:'false'}
    await runGame('Installing locked packages','npm',
      ['ci','--ignore-scripts','--no-audit','--no-fund'],app,tools)
    // Never let the game choose tools from a user's custom search path.
    tools.PATH=managedBin?managedBin+':/usr/bin:/bin':path.dirname(process.execPath)+':/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin'
    // Keep project code away from credentials, the network and other projects.
    const area = JSON.stringify(root)
    const profile = '(version 1)(deny default)(allow sysctl-read file-read-metadata process-fork)(allow signal (target self))' +
      '(allow file-read* file-write* (subpath '+area+') (literal "/dev/null"))' +
      '(allow file-read* (literal "/") (literal "/dev/urandom") (literal "/dev/random") (subpath "/System") (subpath "/Library/Developer"))' +
      '(allow file-read* process-exec (subpath "/bin") (subpath "/usr") (subpath "/opt/homebrew") (subpath '+area+') (literal '+JSON.stringify(process.execPath)+'))'
    const access=managedBin?'(allow file-read* process-exec (subpath '+JSON.stringify(path.dirname(managedBin))+'))':''
    const run = (step,...args) => runGame(step,'/usr/bin/sandbox-exec',['-p',profile+access,...args],app,tools)
    const tests = fs.readdirSync(path.join(app,'test')).filter(f=>f.endsWith('.test.js')).sort()
    if (!tests.length) fail('No game tests found.')
    const log = await run('Game tests',process.execPath,'--test','--test-reporter=spec',...tests.map(n=>'test/'+n))
    const passed = Number(log.match(/^ℹ pass (\d+)$/m)?.[1])
    if (!passed || !['tests '+passed,'fail 0','skipped 0','cancelled 0','todo 0'].every(k=>log.includes('ℹ '+k+'\n')))
      fail('Incomplete game tests. Check for skipped or failed tests.')
    await run('Packaging the game','/bin/bash','scripts/package.sh')
    const file = path.join(app,'demo-game-server.tar.gz')
    const st = fs.lstatSync(file)
    if (!st.isFile() || !st.size || st.size>128*1024*1024 || fs.realpathSync(file)!==file)
      fail('Expected a regular game package under 128 MB.')
    const bytes = fs.readFileSync(file)
    const result={passed,bytes,sha256:gameHash(bytes)}
    if(preview){
      result.assets=readGameAssets(root)
      result.practice={app,root,profile}
      retained=true
    }
    return result
  } finally {
    if(!retained)fs.rmSync(root,{recursive:true,force:true})
  }
}
function installGame(view, bytes) {
  if (!gameAlias(view.alias) || !sha(view.tip) || gameHash(bytes)!==view.sha256)
    fail('Invalid game server or package.')
  const env = {PATH:process.env.PATH,HOME:os.homedir(),SSH_AUTH_SOCK:process.env.SSH_AUTH_SOCK}
  if(view.profile.server){
    const bound=boundHost()
    if(bound?.server!==view.profile.server||bound.device!==view.profile.device)fail('Recheck the server and device before publishing.')
  }
  return runGame('Updating the game server','ssh',[
    ...gameConnection(view.profile),'sudo','-n','/usr/local/sbin/fd-demo',view.tip,view.sha256,
  ],os.homedir(),env,bytes)
}

return {checkoutTracked,buildGame,installGame}
}

// Read back only. Losing the response to an update never triggers a second send.
export async function confirmDirect(p,get,guard,save,engine,retry=false){
  const row=p.pendingGithub,ref=p.github
  function check(){
    guard()
    if(!row?.direct||row!==p.pendingGithub||row.head!==ref.head||
      !/^[0-9a-f]{64}$/.test(row.signature)||(!retry&&row.signature!==p.checked)||
      row.branch!==ref.branch||![row.commit,row.tree].every(x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x)))
      fail('Open the original reviewed project to check this update.')
  }
  check()
  const tip=await get('/branches/'+encodeURIComponent(ref.branch))
  check()
  if(tip.name!==ref.branch)fail('Check the shared branch.')
  if(retry&&tip.commit?.sha===ref.head&&tip.commit.commit?.tree?.sha===ref.tree){
    delete p.pendingGithub
    save()
    return {unchanged:true}
  }
  if(tip.commit?.sha!==row.commit||tip.commit.commit?.tree?.sha!==row.tree)
    fail('The shared version differs. Keep this project. Use Get latest changes in a separate copy and compare before sending anything.')
  const data=await get('/git/commits/'+row.commit)
  check()
  if(data.sha!==row.commit||data.tree?.sha!==row.tree||data.parents?.length!==1||data.parents[0].sha!==ref.head)
    fail('GitHub did not confirm the exact change. Check the project with its owner.')
  const {branch,head,commit,tree,signature,title}=row
  const sent={direct:true,branch,base:branch,commit,head,tree,signature,title,time:Date.now()}
  ;(p.pullRequests??=[]).push(sent)
  delete p.pendingGithub
  engine.log('GitHub updated directly',ref.name+' · '+commit.slice(0,10),p.id,true)
  save()
  // Read-back records the earlier commit only. Never sign or publish subsequent edits.
  return {...sent,earlier:signature!==p.checked}
}
export async function directPolicy(get,ref,link,p,permit){
  const login=link.account.login
  const meta=await get('')
  if(meta.id!==ref.id||meta.full_name!==ref.name||meta.private!==true||meta.permissions?.push!==true||meta.archived||meta.disabled)
    fail('GitHub no longer confirms write access. Reconnect or ask the owner.')
  const branch=encodeURIComponent(ref.branch)
  const status=await get('/branches/'+branch)
  if(status.name!==ref.branch||status.commit?.sha!==ref.head)fail('Someone updated GitHub. Keep this copy and choose Get latest changes.')
  if(status.protected!==false)fail('This branch is protected or its rules are unknown. Send a proposal for review.')
  const rules=await get('/rules/branches/'+branch).catch(()=>null)
  if(!Array.isArray(rules)||rules.length)fail('FD cannot confirm an unrestricted branch. Send a proposal instead.')
  if(meta.owner?.type==='User'&&meta.owner.id===link.account.id&&meta.permissions.admin===true)return 'owner'
  const decision=await permit?.(p,login)
  if(!decision)fail('Ask the owner for a direct contribution invitation or send a proposal.')
  return decision
}
export async function checkTools(){
  const list=[['git','Git'],['gh','GitHub CLI'],['node','Node 24'],['npm','npm'],['/bin/bash','Bash'],['/usr/bin/ssh','OpenSSH']]
  const bin=gameBin(),apple=needsAppleTools()
  const results=await Promise.all(list.map(async ([file,label])=>{
    if(file==='git'&&apple)return label
    const search=bin&&['node','npm'].includes(file)?bin+':/usr/bin:/bin':process.env.PATH
    try{
      const {stdout}=await execute(file,[file.endsWith('/ssh')?'-V':'--version'],{timeout:5000,cwd:os.homedir(),
        env:{HOME:os.homedir(),PATH:search,GH_NO_UPDATE_NOTIFIER:'1',npm_config_update_notifier:'false'}})
      if(file==='node'&&!/^v24\./.test(stdout))return label
      return null
    }catch{return label}
  }))
  return {mac:process.platform==='darwin',apple,missing:results.filter(Boolean)}
}


import http from 'node:http'
// Serve static files and the game socket only. Accounts and checkout are never routed.
let closeGame
export function readGameAssets(root){
  const dist=path.join(root,'app','dist'),assets=new Map()
  if(fs.realpathSync(dist)!==dist)fail('Unexpected preview folder.')
  let bytes=0
  function walk(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const f=path.join(dir,entry.name)
      if(entry.name.startsWith('.')||entry.isSymbolicLink())fail('Unexpected preview link or hidden file.')
      if(entry.isDirectory()){walk(f);continue}
      const st=fs.lstatSync(f)
      if(!st.isFile()||st.nlink!==1||fs.realpathSync(f)!==f||assets.size>=10000||(bytes+=st.size)>128*1024*1024)
        fail('This game is too large or contains unsupported preview files.')
      assets.set('/'+path.relative(dist,f),fs.readFileSync(f))
    }
  }
  walk(dist)
  if(!assets.has('/index.html'))fail('The game has no start page.')
  return assets
}
export async function playLocal({assets,practice},validate){
  const {root,app,profile}=practice
  if(!assets?.has('/index.html'))fail('Run the game build again.')
  const startPath='/'+randomUUID(),types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',
    webp:'image/webp',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',woff2:'font/woff2',mp3:'audio/mpeg',ogg:'audio/ogg'}
  const clients=new Set()
  let host,child,timer,guest,closed=false
  const ipc=root+'/practice.sock'
  const server=http.createServer((req,res)=>{
    const url=req.url.split('?')[0],start=url===startPath
    const name=start?'/index.html':url
    const type=types[path.extname(name).slice(1)]
    if(!guest||req.method!=='GET'||req.headers.host!==host||!assets.has(name)||typeof type!=='string'||
      (!start&&(type==='text/html'||req.headers['sec-fetch-site']!=='same-origin'))){
      res.writeHead(404);res.end();return
    }
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Cross-Origin-Opener-Policy':'same-origin','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://${host}; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'`})
    res.end(assets.get(name))
  })
  function stop(){
    if(closed)return
    closed=true
    clearTimeout(timer)
    server.close();server.closeAllConnections()
    for(const s of clients)s.destroy()
    if(child?.pid&&!child.killed)child.kill('SIGKILL')
    assets.clear()
    fs.rmSync(root,{recursive:true,force:true})
    process.off('exit',stop)
    if(closeGame===stop)closeGame=null
  }
  try{
    await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
    host='127.0.0.1:'+server.address().port
    const origin='http://'+host
    // Route listen() to a private Unix socket for this child only. It cannot
    // make outbound connections or expose the account/payment HTTP handlers.
    const launch=`import http from 'node:http'
      const listen=http.Server.prototype.listen
      http.Server.prototype.listen=function(...args){
        return listen.call(this,process.env.PRACTICE_SOCKET,args.at(-1))
      }
      process.stdin.resume()
      process.stdin.on('end',()=>process.exit())
      await import('./server.js')`
    const sandbox=profile+'(deny process-fork)(allow network-bind network-inbound (local unix-socket (literal '+JSON.stringify(ipc)+'))'
    child=spawn('/usr/bin/sandbox-exec',['-p',sandbox+')',process.execPath,'--input-type=module','-e',launch],
      {cwd:app,env:{HOME:root,TMPDIR:root,DATA_DIR:root+'/players',PUBLIC_ORIGIN:origin,PRACTICE_SOCKET:ipc},
       stdio:['pipe','ignore','ignore']})
    process.once('exit',stop)
    child.once('error',stop);child.once('exit',stop)
    for(let i=0;!closed&&!fs.existsSync(ipc)&&i<160;i++)await new Promise(done=>setTimeout(done,50))
    if(closed||!fs.existsSync(ipc))fail('Cannot start practice.')
    guest=await new Promise((ok,no)=>{
      const request=http.get({socketPath:ipc,path:'/',agent:false,signal:AbortSignal.timeout(8000)},res=>{
        res.resume()
        const cookie=res.headers['set-cookie']?.[0]?.split(';')[0]
        if(res.statusCode===200&&/^wyte-out=[a-f0-9-]{36}$/.test(cookie))ok(cookie)
        else no(Error('Practice guest unavailable'))
      })
      request.on('error',no)
    })
    server.on('upgrade',(req,socket,head)=>{
      const key=req.headers['sec-websocket-key']
      if(closed||req.url!=='/ride'||req.headers.host!==host||req.headers.origin!==origin||
        !/^[a-zA-Z0-9+/]{22}==$/.test(key)||clients.size>=8)return socket.destroy()
      clients.add(socket)
      const up=http.request({socketPath:ipc,path:'/ride',agent:false,headers:{
        Host:host,Origin:origin,Cookie:guest,Connection:'Upgrade',Upgrade:'websocket',
        'Sec-WebSocket-Key':key,'Sec-WebSocket-Version':'13'}})
      socket.on('error',()=>socket.destroy())
      socket.on('close',()=>{clients.delete(socket);up.destroy()})
      up.on('error',()=>socket.destroy())
      up.on('response',r=>{r.destroy();socket.destroy()})
      up.on('upgrade',(reply,peer,data)=>{
        const accept=reply.headers['sec-websocket-accept']
        if(socket.destroyed||reply.statusCode!==101||!/^[A-Za-z0-9+/]{27}=$/.test(accept)){
          peer.destroy();socket.destroy();return
        }
        peer.on('error',()=>peer.destroy())
        peer.on('close',()=>socket.destroy())
        socket.on('close',()=>peer.destroy())
        socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
        if(data.length)socket.write(data)
        if(head.length)peer.write(head)
        peer.pipe(socket).pipe(peer)
      })
      up.end()
    })
    validate()
    if(closed)fail('Practice stopped.')
    closeGame?.()
    timer=setTimeout(stop,15*60*1000).unref()
    closeGame=stop
    server.unref()
    return origin+startPath
  }catch{
    stop()
    fail('Could not start this local practice session. Check the game server version, project and Mac tools, then try again.')
  }
}
export async function branchSummary(api,name,branch){
  try{
    const root='/repos/'+name,ref=encodeURIComponent(branch)
    const tip=await api(root+'/branches/'+ref)
    if(tip.name!==branch||typeof tip.protected!=='boolean')throw Error()
    const rules=await api(root+'/rules/branches/'+ref)
    if(!Array.isArray(rules))throw Error()
    if(rules.some(r=>r?.type==='pull_request'))return 'GitHub lists a pull request rule. FD will only offer proposals here. A specific owner review and bypass permissions are unverified.'
    return tip.protected||rules.length?'Branch rules found. Use a proposal. Owner review is unverified.':'No branch restrictions reported. FD asks before sending changes. GitHub does not require owner review here.'
  }catch{return 'Branch rules could not be verified. Use a proposal. A proposal cannot stop someone with GitHub write access from making other changes.'}
}
