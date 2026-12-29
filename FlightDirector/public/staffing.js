export function draftControl(m,btn){
  return m.draft?btn('resumeIdea','Review saved draft','FolderOpen','primary',m.call):''
}
export function teamPanel(s,btn,short=false){
  const plan=s.teamSetup
  if(!plan)return ''
  const label=plan.auto?'Automatic team setup is on':'You manage your team'
  const message=plan.auto?'Your chief picks the team for each project. A security specialist joins when the work needs one. You can change assignments before work starts.':'Let your chief prepare the team, or keep choosing and editing agents yourself.'
  return '<section class="card pad stack"><div class="between cluster"><h3>'+label+'</h3>'+
    btn('staffing',plan.auto?'Manage team setup':'Preview automatic setup','Users')+
    (s.profiles&&!short?btn('fillProfiles','Preview missing personalities','Users'):'')+'</div><p>'+message+'</p>'+(short?'':'<small>Memory and self-improvement have their own settings. Changing team setup leaves them alone.</small>')+'</section>'
}
export function previewProfiles(s,{modal,esc,submit}){
  const {key,rows}=s.profiles
  modal('Add missing personalities?','fillProfiles','<p>Only these empty profiles will change. You can edit them in Agents. Your team, saved memories and AI services stay the same.</p>'+
    rows.map(r=>'<p><strong>'+esc(r.name)+'</strong> '+esc(r.text)+'</p>').join('')+
    '<input type="hidden" name="key" value="'+esc(key)+'"><input type="hidden" name="confirm" value="fill">'+submit('Fill these empty profiles'))
}
export function teamDialog(s,{modal,submit,esc,btn,roleName,go}){
  const {auto,message,key,roster=[],add=[]}=s.teamSetup
  if(message){
    const dest=message.includes('Providers')?'Providers':message.includes('Settings')?'Settings':''
    modal('Team setup','staffing','<p>'+esc(message)+'</p>'+btn('close',dest?'Open '+dest:'Close'))
    if(dest)document.querySelector('form[data-form=staffing] button').addEventListener('click',()=>go(dest),{once:true})
    return
  }
  const rows=group=>'<div>'+group.map(p=>'<details class="break"><summary><strong>'+esc(p.name)+' · '+esc(roleName(p.role))+'</strong> <small> / '+esc(p.provider)+'</small></summary><p>'+esc(p.personality)+'</p></details>').join('')+'</div>'
  const info=auto?'<p>You’ll manage future hires. Your chief can still match people from your roster to each project.</p>':
    (roster.length?'<p>Open a name to see how that agent will work. Having a security specialist on the team only uses your plan when they do a check. Each gets a preferred AI service. Your chief chooses the model for each task.</p>'+rows(roster):'<p>Keep your saved people and their model choices.</p>')+
    (add.length?'<h3>Fill these missing roles</h3>'+rows(add):roster.length?'':'<p>You already have the core team. No new people needed now.</p>')+
    '<p>For new ideas with logins, payments or other risks, your chief can add one security specialist and reuse them. Check the team before starting. You can add a specialist for anything we miss.</p>'
  modal(auto?'Switch to manual setup':'Preview automatic setup','staffing',
    '<input type="hidden" name="key" value="'+esc(key)+'"><input type="hidden" name="mode" value="'+(auto?'manual':'auto')+'">'+
    info+'<small>Existing projects and memories stay as they are. This starts no work and grants no access.</small>'+
    submit(auto?'Manage the team myself':'Use automatic setup'))
}
