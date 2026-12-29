// Platform-neutral update protocol. The installed launcher owns the verification key.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomUUID, verify } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import zip from './zip.cjs'

const fail = (msg) => {
  throw Error(msg)
}
const sha = (data) => createHash('sha256').update(data).digest('hex')
export const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
export const mkdir = (f) => fs.mkdirSync(f, { recursive: true, mode: 0o700 })
export function atomic(file, obj) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj), {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.renameSync(tmp, file)
    if (process.platform !== 'win32') {
      const fd = fs.openSync(path.dirname(file), 'r')
      try {
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
    }
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
export function support(
  platform = process.platform,
  env = process.env,
  home = os.homedir(),
) {
  if (env.FD_HOME) return path.resolve(env.FD_HOME)
  const base =
    platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support')
      : platform === 'win32'
        ? env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
        : env.XDG_DATA_HOME || path.join(home, '.local', 'share')
  return path.join(base, 'Flight Director')
}
export function lock(root) {
  mkdir(root)
  const file = path.join(root, '.flight-director.lock')
  const ticket = { pid: process.pid, id: randomUUID() }
  function release() {
    try {
      if (read(file).id === ticket.id) fs.unlinkSync(file)
    } catch {}
  }
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, JSON.stringify(ticket), {
        flag: 'wx',
        mode: 0o600,
      })
      return release
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const { pid } = read(file)
      if (!Number.isSafeInteger(pid) || pid <= 0)
        fail('Invalid workspace lock. Check for another coordinator.')
      try {
        process.kill(pid, 0)
      } catch (err) {
        if (err.code === 'ESRCH' && !i) {
          fs.unlinkSync(file)
          continue
        }
      }
      fail(
        'This workspace is already in use. Quit the other coordinator first.',
      )
    }
  }
}
export function workspace(dir) {
  const file = path.join(dir, 'state.json')
  if (!fs.lstatSync(dir).isDirectory() || !fs.lstatSync(file).isFile())
    fail('Workspace state is missing or linked.')
  const s = read(file)
  if (
    s.version !== 1 ||
    !s.settings ||
    !Array.isArray(s.agents) ||
    !s.agents.length ||
    ![
      'projects',
      'active',
      'queue',
      'lessons',
      'chat',
      'usage',
      'activity',
      'dreams',
      'scouts',
    ].every((k) => Array.isArray(s[k])) ||
    s.agents.some((a) => !a.id || !Array.isArray(a.memory)) ||
    s.projects.some((p) => !p.id || !p.files)
  )
    fail('Unsupported or incomplete workspace. The original was not replaced.')
  return s
}
export function busy(s) {
  return !!(
    s.active?.length ||
    s.queue?.length ||
    s.running ||
    s.dreams?.some((d) => ['Dreaming', 'Queued'].includes(d.status))
  )
}
function tree(root, dest) {
  if (!fs.lstatSync(root).isDirectory())
    fail('Workspace path must be a directory, not a link.')
  const entries = []
  function walk(dir) {
    for (const name of fs.readdirSync(path.join(root, dir)).sort()) {
      if (!dir && name === '.flight-director.lock') continue
      const rel = path.join(dir, name),
        src = path.join(root, rel),
        stat = fs.lstatSync(src)
      if (stat.isDirectory()) {
        if (dest) mkdir(path.join(dest, rel))
        entries.push([rel, 'dir'])
        walk(rel)
      } else if (stat.isFile()) {
        const bytes = fs.readFileSync(src)
        if (dest)
          fs.writeFileSync(path.join(dest, rel), bytes, {
            mode: stat.mode & 0o700,
            flag: 'wx',
            flush: true,
          })
        entries.push([rel, sha(bytes)])
      } else
        fail(
          'Links and special files cannot be safely backed up. Update postponed.',
        )
    }
  }
  walk('')
  return entries
}
export function copyWorkspace(src, dest) {
  const relative = path.relative(
    fs.realpathSync(src),
    path.join(fs.realpathSync(path.dirname(dest)), path.basename(dest)),
  )
  if (
    !relative ||
    (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
  )
    fail('Choose a separate workspace.')
  if (busy(workspace(src)))
    fail(
      'Wait for active and queued work to finish before copying or upgrading.',
    )
  fs.mkdirSync(dest, { mode: 0o700 })
  const entries = tree(src, dest)
  if (
    !isDeepStrictEqual(entries, tree(dest)) ||
    !isDeepStrictEqual(entries, tree(src))
  )
    fail('Workspace changed during backup. Retry when idle.')
  workspace(dest)
}
export function importWorkspace(src, root) {
  mkdir(root)
  const dest = path.join(root, 'data')
  if (fs.existsSync(dest))
    fail('An existing workspace cannot be replaced by an import.')
  const dir = fs.existsSync(path.join(src, 'state.json'))
    ? src
    : path.join(src, 'data')
  const tmp = path.join(root, 'import-' + randomUUID())
  if (fs.existsSync(path.join(dir, '.flight-director.lock')))
    fail('Close the original workspace before importing it.')
  try {
    copyWorkspace(dir, tmp)
    fs.renameSync(tmp, dest)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
export function preserved(backup, data) {
  const before = workspace(backup),
    after = workspace(data)
  for (const k of Object.keys(before)) {
    if (['activity', 'settings'].includes(k)) continue
    if (!isDeepStrictEqual(before[k], after[k]))
      fail('Update changed saved ' + k + '. Rolling back.')
  }
  for (const k of Object.keys(before.settings)) {
    if (!isDeepStrictEqual(before.settings[k], after.settings[k]))
      fail('Update changed workspace preferences. Rolling back.')
  }
  const assets = (dir) => tree(dir).filter(([f]) => f !== 'state.json')
  if (!isDeepStrictEqual(assets(backup), assets(data)))
    fail('Workspace assets changed. Rolling back.')
}
export function version(s) {
  if (
    typeof s !== 'string' ||
    !/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(s)
  )
    fail('Invalid release version.')
  return s
}
export function newer(a, b) {
  const x = version(a).split('.').map(Number),
    y = version(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
export function feedURL(value) {
  if (!value) return ''
  let u
  try {
    u = new URL(value)
  } catch {
    fail('Use an HTTPS folder URL.')
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.href.length > 1000
  )
    fail('Use a public HTTPS folder without credentials or query parameters.')
  return u.href.replace(/\/+$/, '') + '/'
}
async function bytes(source, name, limit) {
  if (source.url) {
    const res = await fetch(new URL(name, feedURL(source.url)), {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(name === 'stable.json' ? 10000 : 90000),
    })
    if (
      !res.ok ||
      !res.body ||
      Number(res.headers.get('content-length')) > limit
    )
      fail('Update channel unavailable or file too large.')
    const parts = []
    let n = 0
    for await (const chunk of res.body) {
      if ((n += chunk.length) > limit) fail('Update exceeds size limit.')
      parts.push(chunk)
    }
    return Buffer.concat(parts)
  }
  const f = path.join(source.folder, name)
  const st = fs.lstatSync(f)
  if (!st.isFile() || st.size > limit) fail('Invalid local update file.')
  return fs.readFileSync(f)
}
export function authenticate(envelope, key) {
  if (
    typeof envelope?.payload !== 'string' ||
    typeof envelope.signature !== 'string' ||
    Buffer.from(envelope.signature,'base64').toString('base64')!==envelope.signature ||
    !verify(
      null,
      Buffer.from(envelope.payload),
      key,
      Buffer.from(envelope.signature, 'base64'),
    )
  )
    fail('Invalid update signature. The release was rejected.')
  const m = JSON.parse(envelope.payload)
  version(m.version)
  if (
    m.product !== 'flight-director' ||
    m.channel !== 'stable' ||
    m.launcher !== 1 ||
    !Number.isSafeInteger(m.size) ||
    m.size < 1 ||
    m.size > 64 * 1024 * 1024 ||
    !/^[a-f0-9]{64}$/.test(m.sha256) ||
    typeof m.notes !== 'string' ||
    m.notes.length > 1800
  )
    fail('Invalid or incompatible stable release.')
  return m
}
function familyPackage(dir){
  const v=read(path.join(dir,'version.json'))
  return v.audience==='consumer'&&v.channel==='stable'&&v.launcher===1&&!v.releaseRepo&&feedURL(v.stableFeed).endsWith('/stable/')
}
export function unpack(bytes, manifest, dest) {
  if (bytes.length !== manifest.size || sha(bytes) !== manifest.sha256)
    fail('Update checksum mismatch. The release was rejected.')
  const names = new Set()
  let total = 0
  const files = zip.unzipSync(bytes, {
    filter: (f) => {
      const parts = f.name.split('/')
      const name = f.name.toLowerCase()
      if (
        parts.shift() !== 'FlightDirector' ||
        !parts.length ||
        parts[0].toLowerCase() === 'data' ||
        parts.some(
          (k) =>
            !k ||
            k === '.' ||
            k === '..' ||
            /[:\\\x00-\x1f]|[. ]$/.test(k) ||
            /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(k),
        ) ||
        names.has(name) ||
        names.size > 12000 ||
        (total += f.originalSize) > 200 * 1024 * 1024
      )
        fail('Unsafe or oversized update archive.')
      names.add(name)
      return true
    },
  })
  fs.mkdirSync(dest, { mode: 0o700 })
  for (const [name, content] of Object.entries(files)) {
    const rel = name.slice('FlightDirector/'.length)
    const f = path.join(dest, rel)
    mkdir(path.dirname(f))
    fs.writeFileSync(f, content, {
      flag: 'wx',
      mode: rel === 'Start.command' ? 0o700 : 0o600,
    })
  }
  if (
    read(path.join(dest, 'version.json')).version !== manifest.version ||
    (manifest.audience==='consumer' && !familyPackage(dest)) ||
    !['server.mjs', 'public/app.js', 'public/index.html'].every((f) =>
      fs.existsSync(path.join(dest, f)),
    )
  )
    fail('Incomplete application update.')
}
export async function stage(source, root, key, current) {
  if (!source.url && !fs.existsSync(path.join(source.folder, 'stable.json')))
    return null
  const signed = await bytes(source, 'stable.json', 16384)
  const manifest = authenticate(JSON.parse(signed), key)
  if(!source.consumer&&manifest.audience==='consumer')fail('Release is for a different channel.')
  if(source.consumer){
    requireFamily(manifest)
    if(newer(current,manifest.version)) fail('The update channel is behind this version. Nothing was installed.')
  }
  if (!newer(manifest.version, current)) return null
  const file = 'FlightDirector-' + manifest.version + '.zip'
  const packageBytes = await bytes(source, file, manifest.size)
  const stage = path.join(root, 'Releases', 'pending-' + randomUUID())
  mkdir(stage)
  try {
    unpack(packageBytes, manifest, path.join(stage, 'app'))
    fs.writeFileSync(path.join(stage, 'app.zip'), packageBytes, {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.writeFileSync(path.join(stage, 'stable.json'), signed, {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.rmSync(path.join(stage, 'app'), { recursive: true })
    const name = manifest.version + '-' + manifest.sha256
    const target = path.join(root, 'Releases', name)
    if (!fs.existsSync(target)) fs.renameSync(stage, target)
    else if (
      sha(fs.readFileSync(path.join(target, 'app.zip'))) !== manifest.sha256
    )
      fail('Cached release failed verification.')
    else if(source.consumer){
      const record=path.join(target,'stable.json')
      const cached=authenticate(read(record),key)
      if(cached.audience!=='consumer'||cached.version!==manifest.version||cached.sha256!==manifest.sha256)
        fail('Cached release does not match the signed update.')
      if(cached.issued<manifest.issued && cached.expires<manifest.expires)
        atomic(record,JSON.parse(signed))
    }
    return {name,version:manifest.version,notes:manifest.notes,...(source.consumer?{audience:'consumer'}:{})}
  } finally {
    fs.rmSync(stage, { force: true, recursive: true })
  }
}
function requireFamily(m){
  if(m.audience!=='consumer'||!Number.isSafeInteger(m.expires)||m.expires<=Date.now()||
     !Number.isSafeInteger(m.issued)||m.issued>Date.now()+300000||m.issued>=m.expires||
     m.expires-m.issued>90*86400000)fail('Wrong or expired update channel. Ask for a current installer or retry later.')
}
// Freshness governs new installations. An offline installed release can always reopen.
export function materialize(root, key, choice, family=false) {
  version(choice.version)
  if (!/^\d+\.\d+\.\d+-[a-f0-9]{64}$/.test(choice.name))
    fail('Invalid release directory.')
  const dir = path.join(root, 'Releases', choice.name)
  const m = authenticate(read(path.join(dir, 'stable.json')), key)
  if(!family&&m.audience==='consumer')fail('Release is for a different channel.')
  if(family&&m.audience!=='consumer')fail('Release is for a different channel.')
  if(family&&choice.newInstall){
    if(Number.isSafeInteger(m.expires)&&m.expires<=Date.now())
      throw Object.assign(Error('Update expired. Check for a renewed release.'),{code:'FD_EXPIRED'})
    requireFamily(m)
  }
  if (
    choice.name !== m.version + '-' + m.sha256 ||
    m.version !== choice.version
  )
    fail('Release identity mismatch.')
  const dest = path.join(dir, 'app-' + randomUUID())
  unpack(fs.readFileSync(path.join(dir, 'app.zip')), m, dest)
  return dest
}

// Mac installers use a fixed Swift window. Project HTML stays a resource.
import {execFile as runMacTool} from 'node:child_process'
const windowSource=String.raw`import Cocoa
import WebKit

import CryptoKit

// Keep one working page and one fallback inside this app's sandbox.
// Only a new build gets an automatic data rollback, before it becomes usable.
struct Page: Codable {
    let build: Int
    let html: Data
    let hash: Data
    init(_ build:Int, _ html:Data) {
        self.build=build
        self.html=html
        hash=Data(SHA256.hash(data:html))
    }
    var valid: Bool { !html.isEmpty && hash == Data(SHA256.hash(data:html)) }
}
struct History: Codable {
    var live: Page?
    var prior: Page?
    var attempted: Int?
    var snapshot: String?
    var skip = 0
}

final class Window: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    let window = NSWindow(contentRect: NSMakeRect(0,0,1000,720),
        styleMask: [.titled,.resizable,.closable,.miniaturizable], backing: .buffered, defer: false)
    var web = WKWebView()
    let page = Bundle.main.url(forResource:"index", withExtension:"html")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        NSApp.mainMenu = menu
        func section(_ title:String, _ rows:[(String,String,String)]) {
            let sub = NSMenu(title:title)
            let item = NSMenuItem()
            menu.addItem(item)
            item.submenu = sub
            for (label,action,key) in rows {
                sub.addItem(withTitle:label,action:NSSelectorFromString(action),keyEquivalent:key)
            }
        }
        section("App",[("Quit","terminate:","q")])
        section("Edit",[("Undo","undo:","z"),("Redo","redo:","Z"),("Cut","cut:","x"),
            ("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")])
        section("Window",[("Minimize","performMiniaturize:","m"),("Close","performClose:","w")])
        let recovery=NSMenu(title:"Recovery")
        let entry=NSMenuItem()
        menu.addItem(entry)
        entry.submenu=recovery
        let back=recovery.addItem(withTitle:"Return to earlier version",action:#selector(revert(_:)),keyEquivalent:"")
        back.target=self
        window.isReleasedWhenClosed = false
        window.title = Bundle.main.infoDictionary!["CFBundleName"] as! String
        window.contentView = NSTextField(labelWithString:"Opening app…")
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        prepare()
    }
    func prepare() {
        web.navigationDelegate=self
        web.configuration.userContentController.addUserScript(WKUserScript(source:"window.addEventListener('error',()=>window.__fdLaunchError=true)",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        // WebKit on Mac requires the client entitlement even to load local pages.
        let rules = #"[{"trigger":{"url-filter":".*"},"action":{"type":"block"}},{"trigger":{"url-filter":"^file:"},"action":{"type":"ignore-previous-rules"}},{"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}}]"#
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier:"Offline", encodedContentRuleList:rules) { list,_ in
            guard let list else { self.failed(); return }
            self.web.configuration.userContentController.add(list)
            self.begin()
        }
    }
    var state = History()
    let disk = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("FD-Recovery")
    var target:URL?
    var selected:Page?
    var pending:WKNavigation?
    var ready=false
    var switching=false
    var attempt=0
    let installed = Int(Bundle.main.object(forInfoDictionaryKey:"FDBuild") as! String)!
    let title = Bundle.main.object(forInfoDictionaryKey:"CFBundleName") as! String

    func store(_ next:History) throws {
        try JSONEncoder().encode(next).write(to:disk.appendingPathComponent("history.json"),options:.atomic)
        state=next
    }
    func showError() {
        attempt += 1
        pending=nil
        ready=false
        window.contentView=NSTextField(wrappingLabelWithString:"Could not start safely. Quit and reopen the app, or reinstall the earlier installer. Keep your saved data.")
    }
    func begin(){
        do {
            try FileManager.default.createDirectory(at:disk,withIntermediateDirectories:true)
            let file=disk.appendingPathComponent("history.json")
            if FileManager.default.fileExists(atPath:file.path) {
                state=try JSONDecoder().decode(History.self,from:Data(contentsOf:file))
                guard state.live?.valid != false, state.prior?.valid != false else { showError();return }
            }
            // Load a fixed, empty local page before reading or restoring local storage.
            load(Bundle.main.url(forResource:"start",withExtension:"html")!)
        } catch { showError() }
    }
    func load(_ url:URL) {
        attempt += 1
        let token=attempt
        target=url
        pending=web.loadFileURL(url,allowingReadAccessTo:url)
        DispatchQueue.main.asyncAfter(deadline:.now()+20) {
            if self.attempt==token && !self.ready { self.failed() }
        }
    }
    func choose(_ snapshot:String) throws {
        if let current=state.live, installed < current.build {
            // A manually reinstalled earlier package must run its own bundled page.
            var next=state
            next.skip=max(next.skip,current.build)
            next.live=Page(installed,try Data(contentsOf:page))
            next.prior=nil
            guard let item=next.live,item.valid else {showError();return}
            try store(next)
            try run(item)
            return
        }
        if let current=state.live, installed <= max(current.build,state.skip) {
            try run(current)
            return
        }
        let update=Page(installed,try Data(contentsOf:page))
        guard update.valid else {showError();return}
        if state.live != nil {
            var next=state
            next.attempted=installed
            next.snapshot=snapshot
            try store(next)
        }
        try run(update)
    }
    func run(_ item:Page) throws {
        let url=disk.appendingPathComponent("page.html")
        try item.html.write(to:url,options:.atomic)
        selected=item
        load(url)
    }
    func boot() {
        let token=attempt
        if let failedBuild=state.attempted {
            guard let data=state.snapshot,let old=state.live else {showError();return}
            // Pass the saved string as data. Keep the checkpoint until restoration succeeds.
            web.callAsyncJavaScript("""
              const entries=JSON.parse(snapshot);
              localStorage.clear();
              for(const [key,value] of entries) localStorage.setItem(key,value);
              return JSON.stringify(Object.entries(localStorage).sort())===snapshot;
              """,arguments:["snapshot":data],in:nil,in:.defaultClient){ result in
                guard self.attempt==token else {return}
                guard case .success(let value)=result, value as? Bool == true else {self.showError();return}
                do {
                    var next=self.state
                    next.skip=max(next.skip,failedBuild)
                    next.snapshot=nil
                    next.attempted=nil
                    try self.store(next)
                    try self.run(old)
                } catch {self.showError()}
            }
        } else {
            web.evaluateJavaScript("JSON.stringify(Object.entries(localStorage).sort())") { value,_ in
                guard self.attempt==token else {return}
                guard let snapshot=value as? String else {self.showError();return}
                do {try self.choose(snapshot)} catch {self.showError()}
            }
        }
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!) {
        guard pending===navigation else {return}
        guard let item=selected else {boot();return}
        let token=attempt
        view.evaluateJavaScript("!window.__fdLaunchError && !!document.body && !!(document.body.innerText.trim() || document.body.querySelector('canvas,svg,img,input,video'))") { value,_ in
            guard self.attempt==token else {return}
            guard value as? Bool == true else {self.failed();return}
            do {
                if self.state.live?.build != item.build {
                    var next=self.state
                    next.prior=next.live
                    next.live=item
                    next.snapshot=nil
                    next.attempted=nil
                    try self.store(next)
                }
                self.ready=true
                self.pending=nil
                self.window.title=self.title+" · Build "+String(item.build)+(item.build != self.installed ? " · Recovered" : "")
                self.window.contentView=self.web
                self.window.makeFirstResponder(self.web)
            } catch { self.failed() }
        }
    }
    func failed() {
        guard !switching, state.attempted != nil, selected != nil else {showError();return}
        switching=true
        reset()
    }
    func reset() {
        attempt += 1
        ready=false
        pending=nil
        selected=nil
        web.navigationDelegate=nil
        web.stopLoading()
        window.contentView=NSTextField(labelWithString:"Restoring the previous version…")
        web=WKWebView()
        prepare()
    }
    @objc func revert(_ sender:Any?) {
        guard ready else {return}
        guard let prior=state.prior else {
            let message=NSAlert()
            message.messageText="No earlier version is saved on this Mac."
            message.runModal()
            return
        }
        let alert=NSAlert()
        alert.messageText="Return to build "+String(prior.build)+"?"
        alert.informativeText="Save your work first. This opens the earlier page with your current data. It cannot undo changes to your records."
        alert.addButton(withTitle:"Cancel")
        alert.addButton(withTitle:"Return to earlier version")
        guard alert.runModal() == .alertSecondButtonReturn else {return}
        var next=state
        next.skip=max(next.skip,installed,state.live?.build ?? 0)
        next.live=prior
        next.prior=nil
        do {try store(next);reset()} catch {showError()}
    }
    func webView(_ view:WKWebView,didFail navigation:WKNavigation!,withError error:Error) {
        if pending != nil && pending===navigation {failed()}
    }
    func webView(_ view:WKWebView, didFailProvisionalNavigation navigation:WKNavigation!, withError error:Error) {
        if pending != nil && pending===navigation {failed()}
    }
    func webViewWebContentProcessDidTerminate(_ view:WKWebView) {
        failed()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func webView(_ view:WKWebView, decidePolicyFor action:WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(action.targetFrame?.isMainFrame == true && url?.isFileURL == true &&
            url?.path == target?.path ? .allow : .cancel)
    }
}
let app = NSApplication.shared
let delegate = Window()
app.delegate = delegate
app.run()
`
const plist = body => '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>'+body+'</dict></plist>'
const tool = (cwd,bin,args,message) => new Promise((resolve,reject)=>{
  runMacTool((bin==='spctl'?'/usr/sbin/':'/usr/bin/')+bin,args,
    {cwd,timeout:bin==='xcrun'?420000:120000,killSignal:'SIGKILL',
      env:{PATH:'/usr/bin:/bin',HOME:os.homedir(),TMPDIR:cwd}},
    (e,out)=>e?reject(Error(message)):resolve(out.trim()))
})

async function askMac(run,description) {
  const answer=await run('osascript',['-e','on run argv','-e',
    'display dialog (item 1 of argv) with title "Flight Director" buttons {"Cancel","Sign and send"} default button "Cancel" cancel button "Cancel" with icon caution',
    '-e','return button returned of result','-e','end run',description],'Cancelled. No installer was saved.')
  return answer==='Sign and send'
}

// The desktop process owns the signer, destination and confirmation dialog.
// The project never supplies commands, credentials or a signing identity.
export async function distributeMac({run,app,name,build,identifier,confirm,packageDisk,hash,authorize=askMac}) {
  const setup='Set up one Developer ID Application certificate and the FlightDirector-Fin Apple sign-in on this Mac.'
  const identities=await run('security',['find-identity','-v','-p','codesigning'],setup)
  const ids=[...identities.matchAll(/\b([A-F0-9]{40}) "Developer ID Application: [^"]+ \(([A-Z0-9]{10})\)"/g)]
  if(ids.length!==1)throw Error(setup)
  const [,key,team]=ids[0]
  confirm()
  if(await authorize(run,'Sign '+name+' build '+build+' with Apple team '+team+' and send the complete installer, including its web page, to Apple for safety checks? Only continue if you have permission to share every bundled file. This does not publish it.')!==true)
    throw Error('Cancelled before signing.')
  confirm()
  const signing='Could not sign or verify the app and installer. Check your Developer ID and internet connection.'
  const verifyFile=file=>run('codesign',['--verify','--all-architectures','--strict','--test-requirement',
    '=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "'+team+'"',file],signing)
  const sign=['--force','--timestamp','--sign',key]
  await run('codesign',[...sign,'--options','runtime','--entitlements','sandbox.plist',app],signing)
  await verifyFile(app)
  await packageDisk()
  const file='test.dmg'
  await run('codesign',[...sign,'--identifier',identifier+'.installer',file],signing)
  await verifyFile(file)
  const before=hash()
  confirm()
  const check='Apple did not confirm this installer. Check the FlightDirector-Fin sign-in and Apple’s submission history before trying again.'
  const result=await run('xcrun',['notarytool','submit',file,'--keychain-profile','FlightDirector-Fin','--wait','--timeout','5m','--output-format','json'],check)
  let reply
  try {reply=JSON.parse(result)} catch {throw Error(check)}
  if(reply?.status!=='Accepted'||!reply.id||before!==hash())throw Error(check)
  confirm()
  await run('xcrun',['stapler','staple',file],check)
  await run('xcrun',['stapler','validate',file],check)
  await verifyFile(file)
  await run('spctl',['--assess','--type','open','--context','context:primary-signature',file],check)
}

export async function makeMacImage(input,downloads,confirm,authorize) {
  if(process.platform!=='darwin')throw Error('Make this installer on a Mac.')
  const {name,html,build=1,distribution=false}=input
  if(!Number.isSafeInteger(build)||build<1||typeof distribution!=='boolean')throw Error('Invalid app build.')
  const identifier=distribution?input.identifier.replace('local.','app.'):input.identifier
  if(!/^[a-z0-9 -]{1,50}$/i.test(name)||!/^local\.flightdirector\.p[a-f0-9]{32}$/.test(input.identifier))
    throw Error('Check the app name and try again.')
  if(!fs.existsSync(downloads))throw Error('Your Downloads folder is missing.')
  const tools='Ask the Mac owner to set up Apple’s Command Line Tools with Swift, then try again.'
  if(!fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/swiftc')&&
    !fs.existsSync('/Applications/Xcode.app/Contents/Developer/usr/bin/swiftc'))throw Error(tools)
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'fd-build-'))
  try {
    const folder=path.join(work,'image'), app=path.join(folder,name+'.app')
    const contents=path.join(app,'Contents')
    fs.mkdirSync(path.join(contents,'MacOS'),{recursive:true})
    fs.mkdirSync(path.join(contents,'Resources'))
    const run=(bin,args,msg)=>tool(work,bin,args,msg)
    fs.writeFileSync(path.join(work,'main.swift'),windowSource)
    await run('xcrun',['swiftc','-target',(process.arch==='arm64'?'arm64':'x86_64')+'-apple-macosx13.0','main.swift','-o',path.join(contents,'MacOS','Desktop')],tools)
    fs.writeFileSync(path.join(contents,'Resources','start.html'),'<!doctype html><title>Starting</title>')
    fs.writeFileSync(path.join(contents,'Resources','index.html'),html)
    fs.writeFileSync(path.join(contents,'Info.plist'),plist(Object.entries({
      CFBundleName:name,CFBundleExecutable:'Desktop',CFBundleIdentifier:identifier,
      CFBundlePackageType:'APPL',CFBundleVersion:String(build),CFBundleShortVersionString:'1.0.'+build,FDBuild:String(build),
    }).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('')))
    fs.writeFileSync(path.join(work,'sandbox.plist'),plist('<key>com.apple.security.app-sandbox</key><true/><key>com.apple.security.network.client</key><true/>'))
    const sign='The Mac could not sign or verify this local test app.'
    const disk='The Mac could not make or check the installer. Check free space and try again.'
    const image=path.join(work,'test.dmg')
    const hash=()=>sha(fs.readFileSync(image))
    async function packageDisk(){
      fs.symlinkSync('/Applications',path.join(folder,'Applications'))
      await run('hdiutil',['create','-quiet','-fs','HFS+','-format','UDZO','-volname','FD '+name.slice(0,22),'-srcfolder',folder,'test.dmg'],disk)
      await run('hdiutil',['verify','-quiet','test.dmg'],disk)
    }
    if(distribution){
      await distributeMac({run,app,name,build,identifier,confirm,packageDisk,hash,authorize})
    } else {
      await run('codesign',['--force','--sign','-','--entitlements','sandbox.plist',app],sign)
      await run('codesign',['--verify','--strict',app],sign)
      await packageDisk()
    }
    const file=name+' - '+(distribution?'Apple Checked':'Local Test')+' '+build+' '+randomUUID().slice(0,8)+'.dmg'
    const stage=fs.mkdtempSync(path.join(downloads,'.fd-save-'))
    try {
      const copy=path.join(stage,'installer.dmg')
      fs.copyFileSync(image,copy,fs.constants.COPYFILE_EXCL)
      if(hash()!==sha(fs.readFileSync(copy)))throw Error(disk)
      confirm()
      fs.linkSync(copy,path.join(downloads,file))
      return file
    } finally {fs.rmSync(stage,{recursive:true,force:true})}
  } catch(e) {
    if(e.code)throw Error('Check free space and access to Downloads, then try again.')
    throw e
  } finally {
    fs.rmSync(work,{recursive:true,force:true})
  }
}
