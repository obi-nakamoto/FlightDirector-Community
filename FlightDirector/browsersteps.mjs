// Never log Playwright calls or page contents.
import {setTimeout as delay} from 'node:timers/promises'

export const shorten=(s,len=220)=>
  String(s).replace(/\s+/g,' ').trim().slice(0,len)

class StepAssertionError extends Error{}
export const FAILURE_STATE_MAX_BYTES=320
export const operations=['fill','type','select','click','check','uncheck','press','reload']
export const assertions=['text','contains','value','checked','visible','hidden','enabled','disabled','focused']
const expectedFor={
  hidden:'hidden',visible:'visible',enabled:'enabled',disabled:'disabled',focused:'focused',
  checked:'checked',text:'exact-text',contains:'text-match',value:'value-match',
  click:'visible-enabled',fill:'visible-editable',type:'visible-editable',select:'visible-selectable',
  check:'visible-checkable',uncheck:'visible-checkable',press:'visible-interactive',
}
const validObservedStates= new Set(['missing','hidden','visible'])
const validExpectedStates= new Set([...Object.values(expectedFor),'unchecked'])
const validStepActions= new Set([...operations,...assertions])

export const displaySelector=selector=>
  typeof selector==='string'&&/^[a-z0-9_#. >+-]+$/i.test(selector)
    ?shorten(selector,160):'(selected control)'

export function boundFailureState(raw){
  if(!raw||!validStepActions.has(raw.action)||!validExpectedStates.has(raw.expected)) return null
  const obs=raw.observed
  if(!obs||!validObservedStates.has(obs.state)) return null
  const matches=Number.isInteger(obs.matches)
    ?Math.max(0,Math.min(obs.matches,99))
    :obs.state==='missing'
      ?0
      :1
  const observed={
    state:obs.state,
    disabled: typeof obs.disabled==='boolean'?obs.disabled:null,
    matches,
    ...(typeof obs.focused==='boolean'?{focused:obs.focused}:{}),
    ...(typeof obs.checked==='boolean'?{checked:obs.checked}:{}),
  }
  const out={
    step:Number.isInteger(raw.step)?Math.max(1,Math.min(raw.step,99)):1,
    action:raw.action,
    selector:displaySelector(raw.selector),
    expected:raw.expected,
    observed,
  }
  const fits=(candidate=out)=>
    Buffer.byteLength(JSON.stringify(candidate),'utf8')<=FAILURE_STATE_MAX_BYTES
  const shrinkSelector=()=>{
    const base=out.selector
    let lo=0,
      hi=base.length
    while(lo<hi){
      const mid=(lo+hi+1)>>1
      const next=base.slice(0,mid)+(mid<base.length?'...':'')
      if(fits({...out,selector:next}))lo=mid
      else hi=mid-1
    }
    out.selector=lo>0?base.slice(0,lo)+(lo<base.length?'...':''):''
  }
  if(!fits())shrinkSelector()
  if(!fits()){
    delete out.observed.focused
    delete out.observed.checked
    shrinkSelector()
  }
  return fits()?out:null
}

export function formatFailureState(fs){
  if(!fs?.observed) return ''
  const {expected,observed}=fs
  const details=[]
  for (const [key,yes,no] of [['disabled','disabled','enabled'],['focused','focused','unfocused'],['checked','checked','unchecked']]){
    if(typeof observed[key]==='boolean')details.push(observed[key]?yes:no)
  }
  if(observed.matches>1)details.push(observed.matches+' matches')
  return (
    'expected '+expected+' · observed '+observed.state+(details.length?' ('+details.join(', ')+')':'')
  )
}

async function inspectFailureState(page,step,stepNumber){
  if(!page||!step?.selector||!Object.hasOwn(expectedFor,step.action)) return null
  try{
    const {action,selector}=step
    const expected=action==='checked'&&step.value!=='true'?'unchecked':expectedFor[action]
    const info={step:stepNumber,action,selector,expected}
    const locator=page.locator('css='+selector)
    const rawCount= await locator.count()
    const matches=Math.min(rawCount,99)
    if(!matches) return boundFailureState({...info,observed:{state:'missing',disabled:null,matches}})
    const sample=Math.min(rawCount,5)
    let visibleIndex=-1
    for (let i=0;i<sample;i++){
      if(await locator.nth(i).isVisible({timeout:150}).catch(()=>false)){
        visibleIndex=i
        break
      }
    }
    const target=locator.nth(visibleIndex>=0?visibleIndex:0)
    // Sample state flags only.
    const probe= await target
      .evaluate(
        (el,action)=>{
          const aria=el.getAttribute('aria-disabled')
          let disabled=null
          if(aria==='true')disabled=true
          else if(aria==='false')disabled=false
          else if(/^(BUTTON|INPUT|SELECT|TEXTAREA|OPTION|OPTGROUP|FIELDSET)$/.test(el.tagName))
            disabled=el.matches(':disabled')
          const out={disabled}
          if(action==='focused')out.focused=el===document.activeElement
          if(['checked','check','uncheck'].includes(action)){
            const ac=el.getAttribute('aria-checked')
            if(ac==='true'||ac==='false')out.checked=ac==='true'
            else if(
              el.tagName==='INPUT'&&
              (el.type==='checkbox'||el.type==='radio')
            )
              out.checked=!!el.checked
          }
          return out
        },step.action,{timeout:300},
      )
      .catch(()=>({disabled:null}))
    return boundFailureState({
      ...info,
      observed:{state:visibleIndex>=0?'visible':'hidden',matches,
        disabled:probe.disabled,focused:probe.focused,checked:probe.checked},
    })
  }catch{
    return null
  }
}

export async function perform(page,step){
  const {action,selector,value}=step
  if(action==='reload') return page.reload({waitUntil:'load'})
  const target=page.locator('css='+selector)
  if(action==='type'){
    await target.selectText()
    return target.pressSequentially(value)
  }
  if(action==='select') return target.selectOption({value})
  if(action==='fill'||action==='press') return target[action](value)
  if(['click','check','uncheck'].includes(action)) return target[action]()
  if(['visible','hidden'].includes(action)){
    await target.waitFor({state:action})
    return action
  }
  await target.waitFor({state:'visible'})
  if(['enabled','disabled','focused'].includes(action)){
    const state=action==='focused'
        ? await target.evaluate((el)=>el===document.activeElement)
        : await target.isEnabled()
    if(state!==(action!=='disabled'))
      throw new StepAssertionError('Expected '+displaySelector(selector)+' to be '+action)
    return action
  }
  const end=Date.now()+1600
  let actual
  do{
    actual=action==='value'
        ? await target.inputValue()
        :action==='checked'
          ?String(await target.isChecked())
          :shorten(await target.innerText(),8192)
    const expected=action==='value'?value:shorten(value,300)
    if(action==='contains'?actual.includes(expected):actual===expected)
      return action==='value'?'(matched)':shorten(actual,320)
    await delay(75)
  }while(Date.now()<end)
  if(action==='value'){
    // Show the expected value only for cleared, ordinary inputs.
    const cleared=actual===''&& await target.evaluate(el=>
      el.tagName==='INPUT'&&['text','number'].includes(el.type)&&
      !el.autocomplete&&!el.hasAttribute('aria-labelledby')&&!el.hasAttribute('data-private')&&
      !/password|token|secret|credential|pin|otp|card|cvv|cvc|ssn|social[ _-]*security|security[ _-]*code/i.test(
        [el.name,el.id,el.placeholder,el.getAttribute('aria-label'),...Array.from(el.labels||[],label=>label.textContent)].join(' '))
    ).catch(()=>false)
    if(!cleared) throw new StepAssertionError('Expected value mismatch on input')
  }
  throw new StepAssertionError(
    'Expected '+JSON.stringify(value)+' but saw '+JSON.stringify(shorten(actual)),
  )
}

export async function describeFailure(result,current,fault,error,page,activeStep,activeStepNumber){
  let stateSummary=''
  if(!fault&&activeStep?.selector&&page){
    let timer
    const failureState= await Promise.race([
      inspectFailureState(page,activeStep,activeStepNumber),
      new Promise(resolve=>{timer=setTimeout(resolve,600,null)}),
    ]).finally(()=>clearTimeout(timer))
    if(failureState){
      result.failureState=failureState
      stateSummary=formatFailureState(failureState)
    }
  }
  const detail=fault
    ?fault
    :error instanceof StepAssertionError
      ?shorten(
          error.message+(stateSummary?' · '+stateSummary:''),
          360,
        )
      :activeStep?(stateSummary?stateSummary+' · ':'')+
        (error.name==='TimeoutError'?'Step timed out':'Unable to complete this step')+
        (/intercepts pointer events/i.test(error.message)?' · Another element blocked the action':
         /options? not found|did not find some options/i.test(error.message)?' · Option unavailable':''):
        shorten(
          error.message.replace(/\x1b\[[0-9;]*m/g,'').split('\n')[0],
          180,
        )
  result.error=current+' · '+detail
}
