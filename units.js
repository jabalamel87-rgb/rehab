/* الهوية البصرية للوحدات الطبية: لون + أيقونة لكل وحدة. لتعديلها غيّر القيم هنا فقط. */
(()=>{
const T={
 "وحدة الشلل الدماغي":{c:"#7b5fc4",i:"🧠"},
 "وحدة العلاج الطبيعي / رجال":{c:"#2b7fc1",i:"👨"},
 "وحدة العلاج الطبيعي / نساء":{c:"#d1568a",i:"👩"}
},FALL=["#2f9d8f","#c9822b","#6c8a2f","#8a5a44"];
const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const th=u=>{if(!u)return{c:"#8a9a96",i:"🏥"};if(T[u])return T[u];let h=0;for(const ch of u)h=(h*31+ch.charCodeAt(0))>>>0;return{c:FALL[h%FALL.length],i:"🏥"}};
window.uTheme=th;
window.uColor=u=>th(u).c;
window.uBar=u=>`border-inline-start:6px solid ${th(u).c}`;
window.uChip=u=>{const t=th(u);return `<span class="uc" style="--uc:${t.c}">${t.i} ${e(u||"—")}</span>`};
})();
