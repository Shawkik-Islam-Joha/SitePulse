// Run in a fresh SitePulse extension test page only. No live sites are visited.
export async function sampleHistory() {
  const {getDayKey,addDays,resolveCategoryId,recapYear} = await import('/src/shared/utils.js');
  const {createEmptyDay,createDefaultState} = await import('/src/shared/storage.js');
  const sample = createDefaultState();
  sample.settings.trackingEnabled = true;
  sample.dismissedRecapYear = recapYear(Date.now());
  const names = ['github.com','youtube.com','notion.so','reddit.com','figma.com','en.wikipedia.org','mail.google.com','stackoverflow.com'];
  const groups = ['development','entertainment','work','social','work','education','communication','development'];
  sample.domainCategories=Object.fromEntries(names.map((host,i)=>[host,groups[i]]));
  sample.limits = ['youtube.com','reddit.com','entertainment','social'].map((target,i)=>({
    id:'sample_'+i, target, type:i<2?'site':'category', enabled:true, strict:i===1,
    limitMs:[60,30,90,45][i]*60000, warnPercent:80, daysOfWeek:[0,1,2,3,4,5,6]
  }));
  const today=getDayKey();
  for(let n=0;n<42;n++){
    const day=createEmptyDay();
    names.forEach((host,i)=>{
      const minutes=[52,38,31,17,24,11,12,8][i];
      const time=Math.round(minutes*[1,.62,1.24,.85,1.08,.51,.74][n%7]+(n*i)%7);
      const ms=time*60000;
      const h=[9,17,10,18,14,19,8,15][i];
      const visits=1+Math.floor(time/16);
      day.sites[host]={ms,hours:{[h]:ms},sessions:visits,sessionHours:{[h]:visits},longestMs:Math.ceil(ms/visits)};
      day.totalMs+=ms;
      day.hours[h]+=ms;
      day.totalSessions+=visits;
      const k=resolveCategoryId(host,sample.domainCategories);
      day.categories[k]=(day.categories[k]||0)+ms;
    });
    sample['day:'+addDays(today,-n)]=day;
  }
  await chrome.storage.local.set(sample);
}
