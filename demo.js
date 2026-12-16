(() => {
  "use strict";
  const key = "careconnect-demo-flow-v1";
  const initial = () => ({status:"scheduled", minutes:0, events:[], alertSent:false, followup:null, lateReply:false});
  const copy = {
    scheduled:["READY","","Scenario ready","Send the scheduled reminder to begin."],
    awaiting:["WAITING FOR REPLY","warning","Reminder sent","The first 30-minute response window is open."],
    secondWindow:["SECOND WINDOW","warning","No reply yet","The first 30 minutes passed. Continue waiting or simulate a late reply."],
    confirmedOnTime:["CONFIRMED","","Dose confirmed on time","The patient replied during the first response window."],
    confirmedLate:["LATE CONFIRMATION","warning","Late reply recorded","The caregiver alert stays open until follow-up."],
    unconfirmed:["FOLLOW-UP NEEDED","danger","No confirmation received","The dose is unconfirmed after 60 minutes. A caregiver alert is shown below."],
    resolvedTaken:["FOLLOW-UP COMPLETE","","Caregiver follow-up recorded","The caregiver reports that the patient said the dose was taken."],
    clinicReview:["CLINIC REVIEW","danger","Follow-up needs review","The caregiver outcome is recorded for clinic follow-up."]
  };
  function load(){
    try { const value=JSON.parse(localStorage.getItem(key)); if(value&&Array.isArray(value.events)&&copy[value.status]) return value; } catch(e){}
    return initial();
  }
  let state=load();
  const $=id=>document.getElementById(id);
  const send=$("sendReminder"), advance=$("advanceClock"), reply=$("replyOne");
  function save(){try{localStorage.setItem(key,JSON.stringify(state));}catch(e){}}
  function event(type,title,detail){state.events.push({type,title,detail,time:new Date().toISOString()});}
  function time(value){return new Date(value).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});}
  function bubble(text,outgoing,when){
    const node=document.createElement("div"); node.className="demo-bubble"+(outgoing?" outgoing":""); node.append(document.createTextNode(text));
    const meta=document.createElement("small"); meta.textContent=(outgoing?"CareConnect · ":"Patient · ")+time(when); node.append(meta); return node;
  }
  function renderMessages(){
    const list=$("messageThread"); list.replaceChildren();
    const items=state.events.filter(x=>x.type==="reminder"||x.type==="reply");
    if(!items.length){const p=document.createElement("p");p.className="demo-empty";p.textContent="No messages yet. Send the reminder to begin.";list.append(p);return;}
    items.forEach(x=>list.append(bubble(x.detail,x.type==="reminder",x.time)));
    $("phoneClock").textContent=time(items[items.length-1].time);
  }
  function renderEvents(){
    const list=$("eventList");list.replaceChildren();
    if(!state.events.length){const li=document.createElement("li");li.className="demo-empty";li.textContent="Activity will appear here as you run the scenario.";list.append(li);return;}
    state.events.slice().reverse().forEach(x=>{const li=document.createElement("li");li.className="demo-event";
      const t=document.createElement("time");t.textContent=time(x.time);
      const title=document.createElement("strong");title.textContent=x.title;
      const detail=document.createElement("span");detail.textContent=x.detail;li.append(t,title,detail);list.append(li);});
  }
  function renderAlert(){
    const panel=$("caregiverAlert");panel.hidden=!state.alertSent;if(!state.alertSent)return;
    $("caregiverAlertMessage").textContent="We have not received a confirmation for Gogo Maria's 8:00 AM dose. Please check in.";
    $("followupActions").hidden=Boolean(state.followup);
    const text={
      "reported-taken":"Follow-up complete. Caregiver reports the patient said the dose was taken.",
      "reported-not-taken":"Caregiver reports the dose was not taken. Clinic review is needed; this demo does not advise a medication change.",
      "unable-to-reach":"Patient could not be reached. Follow-up is flagged for clinic review."
    };
    $("followupStatus").textContent=state.followup?text[state.followup]:(state.lateReply?"A late patient reply was recorded. The alert remains open until caregiver acknowledgement.":"Choose the caregiver's reported outcome. No reply alone does not confirm a missed dose.");
  }
  function renderProgress(){
    const done=[];
    if(state.status!=="scheduled")done.push("reminder");
    if(["confirmedOnTime","confirmedLate","unconfirmed","resolvedTaken","clinicReview"].includes(state.status))done.push("response");
    if(["confirmedOnTime","confirmedLate","resolvedTaken","clinicReview"].includes(state.status))done.push("outcome");
    if(state.alertSent&&state.followup)done.push("followup");
    document.querySelectorAll(".demo-steps li").forEach(li=>{const n=li.dataset.step;li.classList.toggle("is-complete",done.includes(n));
      li.classList.toggle("is-current",!done.includes(n)&&((n==="reminder"&&state.status==="scheduled")||(n==="response"&&["awaiting","secondWindow"].includes(state.status))||(n==="outcome"&&state.status==="unconfirmed")||(n==="followup"&&state.alertSent&&!state.followup)));});
  }
  function render(){
    const c=copy[state.status]||copy.scheduled,badge=$("statusBadge");badge.textContent=c[0];badge.dataset.tone=c[1];
    $("statusTitle").textContent=c[2];$("statusDescription").textContent=c[3];
    send.disabled=state.status!=="scheduled";
    advance.disabled=!["awaiting","secondWindow"].includes(state.status);
    advance.textContent=state.minutes===30?"Advance to 60 minutes":"Advance clock by 30 minutes";
    reply.disabled=!["awaiting","secondWindow","unconfirmed"].includes(state.status);
    const hints={scheduled:"Choose a reminder or response path to begin.",awaiting:"Reply now, or advance the demo clock by 30 minutes.",secondWindow:"No reply after 30 minutes. Wait another 30 minutes or simulate a late reply.",unconfirmed:"The caregiver alert is simulated. Choose a follow-up outcome below."};
    $("actionHint").textContent=hints[state.status]||"Scenario recorded. Reset to replay another outcome.";
    renderMessages();renderEvents();renderAlert();renderProgress();
  }
  send.addEventListener("click",()=>{if(state.status!=="scheduled")return;state.minutes=0;state.status="awaiting";
    event("reminder","Reminder sent (simulated)","CareConnect: It is time for your blue blood pressure tablet. Reply 1 if you have taken it.");save();render();});
  advance.addEventListener("click",()=>{if(state.status==="awaiting"){state.minutes=30;state.status="secondWindow";event("wait","30 minutes passed","No reply has arrived. Continue through the second response window.");}
    else if(state.status==="secondWindow"){state.minutes=60;state.alertSent=true;state.status="unconfirmed";
      event("unconfirmed","Dose marked unconfirmed","No reply arrived within 60 minutes. This does not prove the medicine was not taken.");
      event("alert","Caregiver alert (simulated)","We have not received a confirmation for Gogo Maria's 8:00 AM dose. Please check in.");}else return;save();render();});
  reply.addEventListener("click",()=>{if(!["awaiting","secondWindow","unconfirmed"].includes(state.status))return;
    const afterAlert=state.status==="unconfirmed",onTime=state.minutes===0;state.status=onTime?"confirmedOnTime":"confirmedLate";state.lateReply=afterAlert;
    event("reply",onTime?"Patient confirmation received":"Late confirmation received","Patient replied 1. The response time is recorded against this demo dose.");
    if(afterAlert)event("followup","Caregiver follow-up remains open","The late reply is recorded, but the caregiver still needs to acknowledge the alert.");save();render();});
  document.querySelectorAll("[data-followup]").forEach(button=>button.addEventListener("click",()=>{if(!state.alertSent||state.followup)return;
    state.followup=button.dataset.followup;
    if(state.followup==="reported-taken"){state.status="resolvedTaken";event("followup","Caregiver follow-up complete","Caregiver reports the patient said the dose was taken.");}
    else if(state.followup==="reported-not-taken"){state.status="clinicReview";event("followup","Clinic review requested","Caregiver reports the dose was not taken. No medication advice is provided.");}
    else{state.status="clinicReview";event("followup","Clinic review requested","Caregiver could not reach the patient.");}
    save();render();}));
  $("resetDemo").addEventListener("click",()=>{state=initial();try{localStorage.removeItem(key);}catch(e){}render();});
  render();
})();
