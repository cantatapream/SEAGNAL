/** 역할: 위험예측 저장소의 원천 스키마·월말·결측·특보 영역 미공급·수집 실패 응답을 검증한다.
 * [연계] risk_store + 계산기 · 임시 fixture 파일만 읽고 기존 수집 파일/푸시를 수정하지 않는다.
 */
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),io=require('../services/risk_collector_io'),{createStore,timestamp}=require('../services/risk_store'),run=require('./risk_test_helpers');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'risk-store-')),dataDir=path.join(root,'data'),dir=path.join(root,'risk'),configDir=path.join(root,'config'),clientDir=path.join(root,'client');
const now=Date.parse('2026-10-31T12:17:00+09:00'),t='2026-10-31T15:00:00+09:00',next='2026-11-01T12:00:00+09:00';
const write=(base,file,value)=>io.write(path.join(base,file),value);
write(configDir,'risk_spots.json',{_about:{hash:'test'},spots:[{id:'one',name:'관광지',lat:35,lon:129,sgg_name:'부산광역시 중구',major:92,warnZone:'부산앞바다',galeZone:null,beach:false,station:null,coastCell:'92-1',ripBeach:null,hazard:{count:0,zones:[]},geometry:{type:'Polygon',coordinates:[]}}]});
write(clientDir,'assets/warn_zones.geojson',{features:[]});write(clientDir,'assets/warn_zones_land_coastal.geojson',{features:[]});
write(dataDir,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current:{남해:{'부산앞바다':{current:null,upcoming:{wrnTp:'풍랑',wrnLvl:'예비',tmEf:'31일 15시'},children:{'부산앞바다 자식':null}}}}});
write(dataDir,'gale_warnings.json',{updatedAt:new Date(now).toISOString(),rows:[]});
write(dataDir,'zone_forecasts.json',{updatedAt:new Date(now).toISOString(),data:{92:[{tm:'2026103103',wh:4,ws:5},{tm:'2026103106',wh:4,ws:5},{tm:'2026110103',wh:2,ws:8}]}});
write(dir,'sea_cells.json',{v:1,cellDeg:.025,cells:[{i:0,id:'a',haegu:{major:92,sub:1},warnZone:'부산앞바다',warnSubZone:null,ref:{name:'가까운 항구',bearingDeg:45,bearingWord:'북동'}}]});
write(dir,'sea_traffic.json.gz',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),frames:{202610311500:[{gridId:'a',congestionIndex:12}]}});
write(dir,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':25,'2026-11-01':50}},avg30:{one:{gm:20,days:30}}});
write(dir,'events_202610.json',{month:'2026-10',collectedAt:new Date(now).toISOString(),events:[]});
write(dir,'events_202611.json',{month:'2026-11',collectedAt:new Date(now).toISOString(),events:[{name:'다음 달 행사',spotId:'one',start:'2026-11-01',end:'2026-11-02',src:'https://city.example/event'}]});
const store=createStore({dir,dataDir,configDir,clientDir,clock:()=>now});
try{run({
 'KST 한국어 갱신 시각 파싱':a=>a.equal(timestamp('2026. 10. 31. 오후 12:17:00'),now),
 // 2026-10-15: 운영(Fly)은 같은 toLocaleString 이 AM/PM 으로 찍어 특보·해구 예보가 늘 「오래됨」 이었다.
 '운영 형식 AM/PM 갱신 시각도 파싱(PM 12시=정오, AM 12시=자정)':a=>{a.equal(timestamp('2026. 10. 31. PM 12:17:00'),now);a.equal(timestamp('2026. 10. 31. AM 12:17:00'),now-12*3600000);a.equal(timestamp('2026. 10. 31. pm 3:30:48'),Date.parse('2026-10-31T15:30:48+09:00'));},
 '해구 예보: 운영 형식 갱신 시각+최근 판이면 정상, 판이 24시간 넘게 묵었으면 오래됨':a=>{
   const st=(base)=>{const dd=fs.mkdtempSync(path.join(os.tmpdir(),'risk-zf-'));write(dd,'zone_forecasts.json',{updatedAt:'2026. 10. 31. PM 12:10:00',baseTmUtf:base,data:{}});return createStore({dir,dataDir:dd,configDir,clientDir,clock:()=>now}).sources(true).zoneForecasts.status;};
   a.equal(st('2026103100'),'ok');a.equal(st('2026103012'),'ok');a.equal(st('2026102912'),'stale');},
 '관측 wall-clock은 호스트 timezone과 무관한 KST':a=>a.equal(timestamp('2026-10-31 12:17'),now),
 'meta 시간축 규정 끝·정적 표 버전':a=>{const m=store.meta();a.equal(m.timeline.sea.times.at(-1),'2026-11-01T23:00:00+09:00');a.equal(m.timeline.coast.times.at(-1),'2026-11-01T21:00:00+09:00');a.equal(Object.hasOwn(m.timeline.coast,'day3From'),false);a.equal(m.versions.spots,'test');},
 '가(2026-10-15) 연안 2일 제한: 모레 시각은 연안 상세·프레임 모두 400, 내일 21시는 정상':a=>{const day3='2026-11-02T00:00:00+09:00';for(const call of [()=>store.coastDetail('one',day3),()=>store.frame(false,day3)])a.throws(call,e=>e.status===400&&e.message==='잘못된 예보 시각');const last='2026-11-01T21:00:00+09:00',f=store.frame(false,last);a.equal(f.t,last);a.equal(Object.hasOwn(f,'day3Dashed'),false);a.equal(store.coastDetail('one',last).notices.some(n=>n.key==='day3'),false);a.throws(()=>store.coastDetail('one','2026-11-01T21:01:00+09:00'),e=>e.status===400);},
 '가(2026-10-15) 모레가 다음 달이어도 다음 달 행사 파일은 읽지 않음(내일이 다음 달일 때만)':a=>{const at=Date.parse('2026-10-30T12:00:00+09:00'),names=s=>s.sourceFiles().map(f=>path.basename(f)).filter(f=>f.startsWith('events_2026'));a.deepEqual(names(createStore({dir,dataDir,configDir,clientDir,clock:()=>at})),['events_202610.json','events_202610_status.json']);a.deepEqual(names(createStore({dir,dataDir,configDir,clientDir,clock:()=>now})),['events_202610.json','events_202610_status.json','events_202611.json','events_202611_status.json']);},
 '월말 다음 달 행사 파일을 슬라이더 날짜에 사용':a=>{const r=store.coastDetail('one',next);const event=r.rows.find(r=>r.key==='event');a.equal(event.name,'다음 달 행사');a.equal(event.score,1.09);a.equal(r.missing.includes('events'),false);},
 '연안 예비 안내 유지':a=>{a.equal(store.coastDetail('one',t).notices.find(n=>n.key==='warning').prelim[0],'풍랑주의보');},
 '특보 영역 미표시(사용자 2026-10-15 「지도에 특보 영역을 표시하지 말자」): 특보가 있어도 연안·해상 프레임에 특보 구역(borders)이 없고 warningZones 공급도 없다':a=>{for(const at of ['2026-10-31T14:00:00+09:00',t])for(const sea of [false,true])a.equal(Object.hasOwn(store.frame(sea,at),'borders'),false);a.equal(store.warningZones,undefined);},
 '부모 특보를 native null 자식에 상속하지 않음':a=>{write(dir,'sea_cells.json',{cells:[{i:0,id:'a',haegu:{major:92,sub:1},warnZone:'부산앞바다',warnSubZone:'부산앞바다 자식'}]});store.invalidate();const r=store.seaDetail('a',t);a.equal(r.rows.some(r=>r.key==='warning'),false);a.equal(r.rows.find(r=>r.key==='wave').rr,4.34);},
 '혼잡 실패는 정상캐시 유지하며 날씨만 계산·자료없음 표출':a=>{write(dir,'congestion_status.json',{status:'error',lastError:'HTTP 500'});store.invalidate();const r=store.seaDetail('a',t);a.equal(r.rows.find(r=>r.key==='congestion').ci,null);a.ok(r.missing.includes('congestion'));a.equal(store.frame(true,t).cells.length,1);a.equal(store.sources().congestion.status,'error');a.equal(io.read(path.join(dir,'sea_traffic.json.gz')).frames['202610311500'][0].congestionIndex,12);},
 '예보 끝 밖에서는 과거 풍속·파고 연장 금지':a=>{const r=store.coastDetail('one','2026-11-01T21:00:00+09:00');a.ok(r.missing.includes('forecast'));a.equal(r.inputs.forecastAt,null);},
 '시각·없는 지점 400/404와 준비 전 503':a=>{a.throws(()=>store.coastDetail('one','2026-10-31T15:00:00'),e=>e.status===400);a.throws(()=>store.coastDetail('one','2040-01-01T00:00:00Z'),e=>e.status===400);a.throws(()=>store.coastDetail('missing',t),e=>e.status===404);const empty=createStore({dir:path.join(root,'empty'),dataDir:path.join(root,'empty'),configDir:path.join(root,'empty'),clientDir,clock:()=>now});a.throws(()=>empty.spots(),e=>e.status===503);a.equal(empty.sources().warnings.status,'missing');},
 '강풍은 본문 변경 시각보다 성공 heartbeat로 freshness 판단':a=>{write(dataDir,'gale_warnings.json',{savedAt:'2026-10-01T00:00:00Z',rows:[]});write(dir,'gale_status.json',{checkedAt:new Date(now).toISOString()});store.invalidate();a.equal(store.sources().gale.status,'ok');a.equal(store.sources().gale.checkedAt,new Date(now).toISOString());},
 '발효 주의보+예비 경보일 때 해상 점수는 높은 후보(예비가정 경보)·프레임에 특보 구역 없음':a=>{write(dataDir,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current:{남해:{'부산앞바다':{current:{wrnTp:'풍랑',wrnLvl:'주의보'},upcoming:{wrnTp:'풍랑',wrnLvl:'경보',tmEf:'31일 15시'},children:{}}}}});write(dir,'sea_cells.json',{cells:[{i:0,id:'a',haegu:{major:92},warnZone:'부산앞바다'}]});store.invalidate();for(const sea of [false,true])a.equal(Object.hasOwn(store.frame(sea,t),'borders'),false);const r=store.seaDetail('a',t);a.equal(r.rows.find(r=>r.key==='warning').state,'예비가정');a.equal(r.rows.find(r=>r.key==='warning').rr,4.46);},
 '파고 예보 계약은 추가행 없이 각 요소 조건·배수':a=>{write(dataDir,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current:{}});store.invalidate();const r=store.seaDetail('a',t),wave=r.rows.find(r=>r.key==='wave');a.equal(wave.cond,'fcst_only');a.equal(wave.threshold,4);a.equal(wave.rr,4.34);a.equal(wave.used,true);a.equal(r.rows.some(r=>r.key==='forecastOnly'),false);},
 '같은 입력의 프레임·상세 재사용과 입력변경 무효화':a=>{const at='2026-10-31T18:00:00+09:00',first=store.frame(false,at),detail=store.coastDetail('one',at);a.strictEqual(store.frame(false,at),first);a.strictEqual(store.coastDetail('one',at).rows,detail.rows);write(dir,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':50}},avg30:{one:{gm:20,days:30}}});store.sources(true);const changed=store.frame(false,at);a.notStrictEqual(changed,first);a.ok(changed.spots[0][1]>first.spots[0][1]);a.notStrictEqual(store.coastDetail('one',at).rows,detail.rows);},
 // T24(2026-10-16 「5-하루 하나로 합치기」·「1. 가」 그날 3시간 칸 중 가장 높은 값): 연안 지도·상세는 날짜(KST)당 하나. 종전 T7 outlook(시트 시각 막대 칸 색)은 없앴다.
 //   점수가 칸마다 달라지도록 너울(파도 주기 12초 이상이면 +0.3, 칸마다 다른 유일한 연안 점수 요소)을 칸별로 넣은 별도 저장소를 쓴다(다른 검사가 바꾼 파일과 섞이지 않게).
 //   오늘(10-31, 지금 12:17) 칸: 12:17·15·18·21시 — 18시만 13초. 내일(11-01) 칸: 00·03·…·21시 8칸 — 03·15시가 13초(같은 최댓값 → 이른 03시).
 'T24 하루 값: 내일 8칸·오늘 지금부터 남은 칸, 가장 높은 칸(같으면 이른 칸)의 상세, 지도는 관광지마다 그날 최댓값, missing 은 그날 칸 합침, outlook 없음':a=>{
   const td=fs.mkdtempSync(path.join(os.tmpdir(),'risk-day-')),tdata=path.join(td,'data'),trisk=path.join(td,'risk');
   write(tdata,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current:{}});write(tdata,'gale_warnings.json',{updatedAt:new Date(now).toISOString(),rows:[]});
   write(tdata,'zone_forecasts.json',{updatedAt:new Date(now).toISOString(),data:{92:[{tm:'2026103103',wh:4,ws:5},{tm:'2026103106',wh:4,ws:5},{tm:'2026110103',wh:2,ws:8}]}});
   const fct=['2026.10.31 12:00','2026.10.31 15:00','2026.10.31 18:00','2026.10.31 21:00'].concat([0,3,6,9,12,15,18,21].map(h=>'2026.11.01 '+String(h).padStart(2,'0')+':00'));
   write(tdata,'swell_smallzone.json.gz',{baseTm:'2026103100',fctTimes:fct,cells:{'92-1':{wp:[5,5,13,5, 5,13,5,5,5,13,5,5]}}});
   write(trisk,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':25,'2026-11-01':50}},avg30:{one:{gm:20,days:30}}});
   write(trisk,'events_202610.json',{month:'2026-10',collectedAt:new Date(now).toISOString(),events:[]});write(trisk,'events_202611.json',{month:'2026-11',collectedAt:new Date(now).toISOString(),events:[]});
   try{const st=createStore({dir:trisk,dataDir:tdata,configDir,clientDir,clock:()=>now});
     const tomorrow=st.coastDayDetail('one','2026-11-01T00:00:00+09:00'),slots=[0,3,6,9,12,15,18,21].map(h=>'2026-11-01T'+String(h).padStart(2,'0')+':00:00+09:00');
     a.deepEqual(tomorrow.daily,{date:'2026-11-01',peakAt:'2026-11-01T03:00:00+09:00',times:slots,notices:[]},'내일은 00~21시 8칸, 같은 최댓값(03·15시) 중 이른 03시 · 특보·표류 없으면 안내 빈 목록(§16.1 ②)');
     const one=slots.map(at=>st.coastDetail('one',at));a.equal(tomorrow.score,Math.max(...one.map(r=>r.score)));a.ok(one[1].score>one[0].score,'전제: 03시가 00시보다 높다(너울)');a.equal(one[1].score,one[5].score,'전제: 03·15시 같은 값');
     a.equal(tomorrow.t,'2026-11-01T03:00:00+09:00');a.ok(tomorrow.rows.some(r=>r.key==='swell'&&r.periodS===13),'요소 줄은 가장 높은 칸(03시)의 것 — 너울 13초');a.equal(Object.hasOwn(tomorrow,'outlook'),false);a.equal(Object.hasOwn(st.coastDetail('one','2026-11-01T03:00:00+09:00'),'outlook'),false,'칸 상세에도 outlook 없음');
     a.equal(one[1].missing.includes('forecast'),false,'전제: 03시는 해구 예보 범위 안');a.ok(one[5].missing.includes('forecast'),'전제: 15시는 해구 예보 끝 밖');a.ok(tomorrow.missing.includes('forecast'),'하루 값 missing 은 그날 칸을 합친다(한 칸이라도 빠지면 「확인된 요소 기준」)');a.deepEqual(tomorrow.history,{available:false},'주변 연안사고는 그대로 붙는다(집계표 없음)');
     for(const at of ['2026-10-31T12:17:00+09:00','2026-10-31T21:00:00+09:00']){const today=st.coastDayDetail('one',at);a.deepEqual(today.daily,{date:'2026-10-31',peakAt:'2026-10-31T18:00:00+09:00',times:['2026-10-31T12:17:00+09:00','2026-10-31T15:00:00+09:00','2026-10-31T18:00:00+09:00','2026-10-31T21:00:00+09:00'],notices:[]},'오늘은 지금 칸(12:17)부터 21시까지 — 지난 00~12시 칸은 없음 ('+at+')');}
     a.equal(st.coastDayDetail('one','2026-11-01T21:00:00+09:00').daily.date,'2026-11-01','내일 21시는 내일');a.equal(st.coastDayDetail('one','2026-10-31T21:00:00+09:00').daily.date,'2026-10-31','오늘 21시는 오늘(KST 경계 — 00시는 다음 날)');
     for(const bad of ['2026-11-02T00:00:00+09:00','2026-10-31T09:00:00+09:00','2026-10-31T15:00:00'])for(const call of [()=>st.coastDayDetail('one',bad),()=>st.coastDayFrame(bad)])a.throws(call,e=>e.status===400,'모레·지난 시각·시간대 없는 시각은 400: '+bad);
     // 2026-10-19 사용자 화면: 브리핑 관광지 팝업 지도(coast/area-frame)·연안 시트(coast/spot)는 오늘이면 t 없이 부른다 — 종전엔 400 「잘못된 예보 시각」.
     for(const none of [undefined,''])for(const d of [st.coastDayFrame(none).daily,st.coastDayDetail('one',none).daily])a.deepEqual([d.date,d.times[0],d.times.at(-1)],['2026-10-31','2026-10-31T12:17:00+09:00','2026-10-31T21:00:00+09:00'],'t 없으면 지금 — 오늘 하루 값');
     const fr=st.coastDayFrame('2026-11-01T00:00:00+09:00');a.deepEqual(fr.daily,{date:'2026-11-01',times:slots});a.deepEqual(fr.spots,[[0,tomorrow.score]],'지도도 관광지마다 그날 칸 최댓값');a.equal(fr.t,slots[0]);a.equal(fr.day,1);a.equal(Object.hasOwn(fr,'outlook'),false);
     a.deepEqual(st.coastDayFrame('2026-10-31T12:17:00+09:00').spots,[[0,st.coastDetail('one','2026-10-31T18:00:00+09:00').score]],'오늘 지도 = 오늘 남은 칸 최댓값(18시)');
     a.ok(st.coastDayFrame('2026-10-31T15:00:00+09:00').spots[0][1]>st.frame(false,'2026-10-31T15:00:00+09:00').spots[0][1],'하루 값은 한 칸 값과 다르다(15시 칸보다 18시 너울만큼 높음)');
   }finally{fs.rmSync(td,{recursive:true,force:true});}},
 // §16.1 ②(2026-10-16 사용자 「모두 추천대로」): 연안 특보·표류는 점수에 들지 않아 가장 높은 칸과 특보 칸이 다를 수 있다 — 안내는 그날 칸 전부에서 모은다(daily.notices).
 //   오늘 칸 12:17·15·18·21시: 풍랑주의보 발효(31일 18시 해제 → 12:17·15시만), 풍랑 예비특보(연안은 예비를 가정하지 않아 모든 칸), 해수욕장 바람 15시 9·18시 10m/s, 너울 18시 13초(가장 높은 칸 18시).
 //   내일 00~21시: 발효 없음(해제), 예비 모든 칸, 바람 03시 8 · 09시 9 · 12시 11m/s(끊겼다 다시 → 두 묶음).
 'T24 §16.1 ② 하루 안내: 특보가 가장 높은 칸이 아닌 칸에만 있어도 나오고, 이어진 칸은 하나로(시작~끝), 끊기면 따로, 표류는 묶음의 가장 센 바람, 점수는 그대로':a=>{
   const td=fs.mkdtempSync(path.join(os.tmpdir(),'risk-day-notice-')),tdata=path.join(td,'data'),trisk=path.join(td,'risk'),tcfg=path.join(td,'config');
   write(tcfg,'risk_spots.json',{_about:{hash:'test'},spots:[{id:'one',name:'해수욕장',lat:35,lon:129,sgg_name:'부산광역시 중구',major:92,warnZone:'부산앞바다',galeZone:null,beach:true,station:null,coastCell:'92-1',ripBeach:null,hazard:{count:0,zones:[]},geometry:{type:'Polygon',coordinates:[]}}]});
   const alerts=current=>write(tdata,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current});
   alerts({남해:{'부산앞바다':{current:{wrnTp:'풍랑',wrnLvl:'주의보',clrNtcTm:'31일 18시'},upcoming:{wrnTp:'풍랑',wrnLvl:'예비',tmEf:'1일 15시'},children:{}}}});write(tdata,'gale_warnings.json',{updatedAt:new Date(now).toISOString(),rows:[]});
   // 해구 예보 tm 은 UTC — 2026103106 = 10-31 15시 KST.
   const ws={'2026103103':5,'2026103106':9,'2026103109':10,'2026103112':5,'2026103115':5,'2026103118':8,'2026103121':5,'2026110100':9,'2026110103':11,'2026110106':5,'2026110109':5,'2026110112':5};
   write(tdata,'zone_forecasts.json',{updatedAt:new Date(now).toISOString(),data:{92:Object.entries(ws).map(([tm,v])=>({tm,wh:1,ws:v}))}});
   const fct=['2026.10.31 12:00','2026.10.31 15:00','2026.10.31 18:00','2026.10.31 21:00'].concat([0,3,6,9,12,15,18,21].map(h=>'2026.11.01 '+String(h).padStart(2,'0')+':00'));
   write(tdata,'swell_smallzone.json.gz',{baseTm:'2026103100',fctTimes:fct,cells:{'92-1':{wp:[5,5,13,5, 5,5,5,5,5,5,5,5]}}});
   write(trisk,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':25,'2026-11-01':50}},avg30:{one:{gm:20,days:30}}});
   write(trisk,'events_202610.json',{month:'2026-10',collectedAt:new Date(now).toISOString(),events:[]});write(trisk,'events_202611.json',{month:'2026-11',collectedAt:new Date(now).toISOString(),events:[]});
   const K=h=>'2026-10-31T'+h+':00+09:00',N=h=>'2026-11-01T'+String(h).padStart(2,'0')+':00:00+09:00';
   try{const st=createStore({dir:trisk,dataDir:tdata,configDir:tcfg,clientDir,clock:()=>now});
     const today=st.coastDayDetail('one',K('12:17')),peak=st.coastDetail('one',K('18:00'));
     a.equal(today.daily.peakAt,K('18:00'),'전제: 가장 높은 칸은 너울 18시');
     a.deepEqual(peak.notices.find(n=>n.key==='warning').effective,[],'전제: 가장 높은 칸(18시)에는 발효 특보가 없다(18시 해제)');a.deepEqual(st.coastDetail('one',K('15:00')).notices.find(n=>n.key==='warning').effective,['풍랑주의보'],'전제: 15시 칸에는 발효');
     a.deepEqual(today.daily.notices,[
       {key:'warning',name:'풍랑주의보',state:'예비',from:K('12:17'),to:K('21:00'),issued:null,effective:{start:N(15),end:N(15),range:false},release:null},
       {key:'warning',name:'풍랑주의보',state:'발효',from:K('12:17'),to:K('15:00'),issued:null,effective:null,release:{start:K('18:00'),end:K('18:00'),range:false}},
       {key:'drift',windMs:10,target:'소형 보트·레저기구',from:K('15:00'),to:K('18:00')}],'가장 높은 칸 밖(12:17·15시)의 발효 특보가 나오고, 이어진 칸은 하나로(예비 12:17~21시·발효 12:17~15시), 표류는 15~18시 가장 센 10m/s');
     a.deepEqual(today.notices,peak.notices,'위의 notices 는 종전처럼 가장 높은 칸의 것(화면은 daily.notices 를 쓴다)');
     const slots=today.daily.times.map(at=>st.coastDetail('one',at).score);a.equal(today.score,Math.max(...slots),'점수는 그대로 그날 칸 최댓값 — 특보·바람은 점수에 들지 않는다');
     const t15=st.coastDetail('one',K('15:00')),t21=st.coastDetail('one',K('21:00'));a.equal(t15.score,t21.score,'특보·바람 9m/s 있는 15시와 없는 21시 점수가 같다(연안 특보·표류 바람은 점수 밖)');
     // §11.10.36: 표류 target = 칸 시각의 KST 달(10·11월 → 「소형 보트·레저기구」 — risk_score.driftTarget). 칸 하나 상세(종전 notices)에도 같은 말.
     a.deepEqual(st.coastDetail('one',K('15:00')).notices.find(n=>n.key==='drift'),{key:'drift',windMs:9,target:'소형 보트·레저기구'});
     const tomorrow=st.coastDayDetail('one',N(0));
     a.deepEqual(tomorrow.daily.notices,[
       {key:'warning',name:'풍랑주의보',state:'예비',from:N(0),to:N(21),issued:null,effective:{start:N(15),end:N(15),range:false},release:null},
       {key:'drift',windMs:8,target:'소형 보트·레저기구',from:N(3),to:N(3)},
       {key:'drift',windMs:11,target:'소형 보트·레저기구',from:N(9),to:N(12)}],'내일: 발효는 해제돼 없음, 표류는 끊겼다 다시 나오면 따로(03시 / 09~12시)');
     alerts({});st.invalidate();
     a.deepEqual(st.coastDayDetail('one',K('12:17')).daily.notices,[{key:'drift',windMs:10,target:'소형 보트·레저기구',from:K('15:00'),to:K('18:00')}],'특보 없음 → 특보 안내 없음(표류만)');
   }finally{fs.rmSync(td,{recursive:true,force:true});}},
 '결정1(2026-10-16) 연안 특보 시각은 기상청 것 그대로: 태풍(트리)·강풍(육상강풍 행) 모두 발표·발효 예정·해제 예고 시각을 하루 안내에 싣고, 발효 중이면 해제 예고 시각 전 칸은 모두 특보 있음 · coastWarnings 는 지금 걸린 특보와 특보구역':a=>{
   const td=fs.mkdtempSync(path.join(os.tmpdir(),'risk-warn-times-')),tdata=path.join(td,'data'),trisk=path.join(td,'risk'),tcfg=path.join(td,'config');
   write(tcfg,'risk_spots.json',{_about:{hash:'test'},spots:[{id:'one',name:'해수욕장',lat:35,lon:129,sgg_name:'부산광역시 중구',major:92,warnZone:'부산앞바다',galeZone:'부산',beach:false,station:null,coastCell:'92-1',ripBeach:null,hazard:{count:0,zones:[]},geometry:{type:'Polygon',coordinates:[]}}]});
   write(tdata,'weather_alerts.json',{updatedAt:new Date(now).toISOString(),current:{남해:{'부산앞바다':{current:{wrnTp:'태풍',wrnLvl:'경보',tmFc:'2026.10.31 10:00',tmEf:'2026.10.31 09:00',clrNtcTm:'1일 새벽(03시~06시)'},upcoming:null,children:{}}}}});
   write(tcfg,'risk_spot_gale_zones.json',{zoneNames:{L1:'부산'},spots:{one:'L1'}}); // 강풍은 관광지의 구역 번호로 붙인다(2027-01-02)
   write(tdata,'gale_warnings.json',{savedAt:new Date(now).toISOString(),rows:[{src:'warnReady',live:true,zoneCd:'L1',zoneNm:'부산',lvl:'예비',tmFc:'2026.10.31 11:00',tmEf:'31일 밤(21시~24시)',tmEd:'',clrNtcTm:''}]});
   write(trisk,'gale_status.json',{checkedAt:new Date(now).toISOString()});
   write(tdata,'zone_forecasts.json',{updatedAt:new Date(now).toISOString(),data:{92:[]}});
   write(trisk,'events_202610.json',{month:'2026-10',collectedAt:new Date(now).toISOString(),events:[]});write(trisk,'events_202611.json',{month:'2026-11',collectedAt:new Date(now).toISOString(),events:[]});
   const K=h=>'2026-10-31T'+h+':00+09:00',N=h=>'2026-11-01T'+String(h).padStart(2,'0')+':00:00+09:00';
   try{const st=createStore({dir:trisk,dataDir:tdata,configDir:tcfg,clientDir,clock:()=>now});
     const gale={key:'warning',name:'강풍주의보',state:'예비',issued:{start:K('11:00'),end:K('11:00'),range:false},effective:{start:K('21:00'),end:N(0),range:true},release:null};
     const typhoon={key:'warning',name:'태풍경보',state:'발효',issued:{start:K('10:00'),end:K('10:00'),range:false},effective:{start:K('09:00'),end:K('09:00'),range:false},release:{start:N(3),end:N(6),range:true}};
     a.deepEqual(st.coastDayDetail('one',K('12:17')).daily.notices,[{...gale,from:K('12:17'),to:K('21:00')},{...typhoon,from:K('12:17'),to:K('21:00')}],'오늘: 예비 강풍은 발효 예정 21~24시·발표 11시, 태풍경보는 해제 예고 1일 03~06시·발표 10시');
     const tomorrow=st.coastDayDetail('one',N(0));
     for(const at of tomorrow.daily.times.filter(x=>Date.parse(x)<Date.parse(N(6))))a.ok(st.coastDetail('one',at).notices.find(n=>n.key==='warning').effective.includes('태풍경보'),at+' — 해제 예고(03~06시) 전 칸은 특보 있음');
     a.deepEqual(tomorrow.daily.notices.find(n=>n.state==='발효').release,{start:N(3),end:N(6),range:true},'내일 칸에도 같은 해제 예고 시각');
     const cw=st.coastWarnings('one');a.deepEqual(cw.zones,{warn:'부산앞바다',gale:'부산'});
     a.deepEqual(cw.warnings.map(w=>[w.name,w.state,w.source,w.release&&w.release.start,w.effective&&w.effective.start]),[['태풍경보','발효','mmis',N(3),K('09:00')],['강풍주의보','예비','gale',null,K('21:00')]]);
     a.throws(()=>st.coastWarnings('없는곳'),e=>e.status===404);
   }finally{fs.rmSync(td,{recursive:true,force:true});}},
 'U81 집중률 파일의 30일 기하평균(avg30)을 사람 점수에 넘기고, 없으면 사람 요소를 결측으로 둠':a=>{const at='2026-10-31T21:00:00+09:00';let people=store.coastDetail('one',at).rows.find(r=>r.key==='people');a.equal(people.base,20);a.equal(people.baseDays,30);a.equal(people.ratio,2.5);a.ok(Math.abs(people.score-.97*Math.log2(2.5))<1e-12);
   write(dir,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':50}}});store.sources(true);const d=store.coastDetail('one',at);people=d.rows.find(r=>r.key==='people');a.equal(people.missing,true);a.equal(people.score,0);a.ok(d.missing.includes('concentration'));
   write(dir,'tour_concentration.json',{date:'2026-10-31',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':50}},avg30:{one:{gm:20,days:30}}});store.sources(true);},
 '프레임 캐시는 8개 시각을 넘기면 오래된 결과를 버림':a=>{const at='2026-10-31T19:00:00+09:00',first=store.frame(false,at);for(let i=1;i<=8;i++)store.frame(false,'2026-10-31T19:'+String(i).padStart(2,'0')+':00+09:00');a.notStrictEqual(store.frame(false,at),first);},
 '상태 최신읽기는 30초 안 새 실패를 반영·미변경 캐시는 유지':a=>{const at='2026-10-31T20:00:00+09:00',first=store.frame(false,at);a.equal(store.sources().tourConcentration.status,'ok');store.sources(true);a.strictEqual(store.frame(false,at),first);write(dir,'tourConcentration_status.json',{status:'error',lastError:'HTTP 500'});a.equal(store.sources().tourConcentration.status,'ok');a.equal(store.sources(true).tourConcentration.status,'error');a.notStrictEqual(store.frame(false,at),first);},
 '다음 월 행사 실패는 현재 월 상태와 분리':a=>{write(dir,'events_status.json',{status:'error',month:'2026-11',lastError:'HTTP 500'});write(dir,'events_202611_status.json',{status:'error',month:'2026-11',lastError:'HTTP 500',lastRun:new Date(now).toISOString()});store.sources(true);a.equal(store.sources().events.status,'ok');a.equal(store.sources().events.months['2026-11'].status,'error');a.equal(store.frame(false,t).degraded.includes('events'),false);a.equal(store.frame(false,next).degraded.includes('events'),true);a.equal(store.coastDetail('one',next).missing.includes('events'),true);},
 '공식 행사 원천 식별자는 상세행까지 유지':a=>{write(dir,'events_202611_status.json',{status:'ok',month:'2026-11'});write(dir,'events_202611.json',{month:'2026-11',collectedAt:new Date(now).toISOString(),events:[{name:'공식 행사',spotId:'one',start:'2026-11-01',end:'2026-11-02',src:'https://www.visitkorea.or.kr/',sourceType:'tourapi',contentId:'123456'}]});store.sources(true);const r=store.coastDetail('one',next).rows.find(r=>r.key==='event');a.equal(r.sourceType,'tourapi');a.equal(r.contentId,'123456');a.equal(r.events[0].contentId,'123456');},
 '상태의 설계 필드와 갱신 ISO 시각 제공':a=>{const src=store.sources(true);a.equal(src.tourConcentration.date,'2026-10-31');a.equal(src.tourConcentration.spotsMatched,1);a.equal(src.tourConcentration.spotsTotal,1);a.ok(Object.hasOwn(src.zoneForecasts,'base'));a.ok(Object.hasOwn(src.swell,'baseTm'));a.equal(src.swell.frames,0);a.equal(src.events.month,'2026-10');a.equal(src.events.count,0);a.equal(src.events.lastRun,null);a.equal(src.zoneForecasts.updatedAt,'2026-10-31T12:17:00+09:00');},
 '실패한 집중률·행사는 이전 캐시를 보존하되 점수와 정상 근거에서 제외':a=>{write(dir,'tourConcentration_status.json',{status:'error',lastError:'HTTP 500'});write(dir,'events_202611_status.json',{status:'error',month:'2026-11',lastError:'HTTP 500'});store.sources(true);const r=store.coastDetail('one',next),people=r.rows.find(x=>x.key==='people'),event=r.rows.find(x=>x.key==='event');a.equal(people.missing,true);a.equal(people.score,0);a.equal(event.missing,true);a.equal(event.score,0);a.equal(event.events,undefined);a.equal(io.read(path.join(dir,'events_202611.json')).events[0].name,'공식 행사');a.ok(io.read(path.join(dir,'tour_concentration.json')).values.one);},
 '지난 날짜 집중률은 stale로 분리하고 혼잡점수에 사용하지 않음':a=>{write(dir,'tourConcentration_status.json',{status:'ok'});write(dir,'tour_concentration.json',{date:'2026-10-30',collectedAt:new Date(now).toISOString(),values:{one:{'2026-10-31':90}}});store.sources(true);a.equal(store.sources().tourConcentration.status,'stale');a.equal(store.coastDetail('one',t).rows.find(r=>r.key==='people').score,0);},
 '첫주 집중률 관측 요약을 KST ISO로 상태에 노출':a=>{write(dir,'tourConcentration_status.json',{status:'ok',observation:{firstRun:new Date(now).toISOString(),windowEndsAt:new Date(now+7*86400000).toISOString(),samples:2,lastObservedAt:new Date(now).toISOString(),lastChangedAt:null}});const r=store.sources(true).tourConcentration.observation;a.equal(r.samples,2);a.equal(r.firstRun,'2026-10-31T12:17:00+09:00');a.equal(r.lastObservedAt,r.firstRun);a.equal(r.lastChangedAt,null);},
 '섬 외곽선 응답(/islands)은 섬 features 만 — 화면이 안 쓰는 공통 육지 geometry(landGeometry)는 싣지 않음(2026-10-16 T5)':a=>{write(configDir,'island_outlines.geojson',{type:'FeatureCollection',features:[{type:'Feature',properties:{name:'섬'},geometry:{type:'Polygon',coordinates:[[[129,35],[129.1,35],[129.1,35.1],[129,35]]]}}]});write(configDir,'risk_spots.json',{...io.read(path.join(configDir,'risk_spots.json')),landGeometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]}});store.invalidate();const r=store.islands();a.equal(r.features.length,1);a.equal('landGeometry' in r,false);},
 // T9(2026-10-16): 연안 상세 history(주변 연안사고) — coast_accidents.json 을 정적 표처럼 읽는다. 관광지 표 해시가 다르면 쓰지 않고 상태 stale + 로그.
 'T9 연안 history 계약: 해시 같으면 목록 그대로·기간·영역 문구, null 관광지·표에 없는 id 는 available:false, 집계표 없으면 missing':a=>{
   const cd=fs.mkdtempSync(path.join(os.tmpdir(),'risk-coast-acc-'));fs.copyFileSync(path.join(configDir,'risk_spots.json'),path.join(cd,'risk_spots.json'));
   const one=[{date:'2024-07-26',year:2024,type:'익수',death:1,missing:0,rescue:0},{date:'2021-08-01',year:2021,type:'기타',death:0,missing:0,rescue:2}];
   write(cd,'coast_accidents.json',{_about:{period:['2020-01-01','2024-12-31'],seaBufferM:500,riskSpotsHash:'test',hash:'h1'},spots:{one}});
   const st=createStore({dir,dataDir,configDir:cd,clientDir,clock:()=>now}),d=st.coastDetail('one',t);
   a.deepEqual(d.history,{available:true,from:'2020-01-01',to:'2024-12-31',area:'이 관광지 구역과 앞바다 500m',accidents:one});a.equal(st.meta().coastAccidents.status,'ok');a.equal(Object.hasOwn(st.sources(true),'coastAccidents'),false,'sources 에는 넣지 않음(감시 원천과 같은 키)');
   write(cd,'coast_accidents.json',{_about:{period:['2020-01-01','2024-12-31'],seaBufferM:500,riskSpotsHash:'test'},spots:{one:null}});st.invalidate();
   a.deepEqual(st.coastDetail('one',t).history,{available:false},'육지 몫이 빈 관광지(null)');
   write(cd,'coast_accidents.json',{_about:{period:['2020-01-01','2024-12-31'],seaBufferM:500,riskSpotsHash:'test'},spots:{other:[]}});st.invalidate();
   a.deepEqual(st.coastDetail('one',t).history,{available:false},'집계표에 없는 관광지');
   a.deepEqual(store.coastDetail('one',t).history,{available:false},'집계표 파일 없음');a.equal(store.meta().coastAccidents.status,'missing');
   fs.rmSync(cd,{recursive:true,force:true});},
 'T9 관광지 표 해시와 집계표 riskSpotsHash 가 다르면 목록을 쓰지 않고(available:false) /meta 상태 stale 과 서버 로그를 남김(조용히 넘기지 않음)':a=>{
   const cd=fs.mkdtempSync(path.join(os.tmpdir(),'risk-coast-acc-'));fs.copyFileSync(path.join(configDir,'risk_spots.json'),path.join(cd,'risk_spots.json'));
   write(cd,'coast_accidents.json',{_about:{period:['2020-01-01','2024-12-31'],seaBufferM:500,riskSpotsHash:'old-spots'},spots:{one:[{date:'2024-07-26',year:2024,type:'익수',death:0,missing:0,rescue:1}]}});
   const logs=[],warn=console.warn;console.warn=(...x)=>logs.push(x.join(' '));let d,src;
   try{const st=createStore({dir,dataDir,configDir:cd,clientDir,clock:()=>now});d=st.coastDetail('one',t);src=st.meta();st.coastDetail('one',t);}finally{console.warn=warn;}
   a.deepEqual(d.history,{available:false});a.equal(src.coastAccidents.status,'stale');a.equal(src.coastAccidents.riskSpotsHash,'old-spots');a.equal(src.coastAccidents.spotsHash,'test');
   a.equal(logs.filter(l=>l.includes('coast_accidents')&&l.includes('riskSpotsHash 불일치')).length,1,'로그 한 번: '+JSON.stringify(logs));
   write(cd,'coast_accidents.json','{bad');const logs2=[];console.warn=(...x)=>logs2.push(x.join(' '));try{const st=createStore({dir,dataDir,configDir:cd,clientDir,clock:()=>now});a.deepEqual(st.coastDetail('one',t).history,{available:false});a.equal(st.meta().coastAccidents.status,'error');}finally{console.warn=warn;}
   a.ok(logs2.some(l=>l.includes('coast_accidents')),'손상도 로그');
   fs.rmSync(cd,{recursive:true,force:true});},
 // 2026-10-18 01:12 KST 사용자 「지금 시간 기준으로 위험예측을 눌러도 격자가 안나오는데」 — 03시 전에는 가장 새 판이 전날 15시 판(날짜=어제)이라
 //   오늘 날짜와만 비교하면 낡음이 되어 해상 위험 예측 지도(unifiedFrame accident)가 빈 목록이었다. 03시가 지나도 오늘 판이 없으면 종전대로 낡음.
 '사고 예보: 00~03시에는 전날 15시 이후 확인한 어제 판이 정상 — 지도 칸이 나옴, 03시 이후 어제 판·03시 전 전날 오전 확인은 낡음':a=>{
   const A=require('../services/sea_accident_collector'),M=require('../services/marine_fusion'),ad=fs.mkdtempSync(path.join(os.tmpdir(),'risk-acc-night-'));
   const checkedAt='2026-10-17T16:10:00+09:00',slots=A.slots(Date.parse(checkedAt)),geometry={type:'Polygon',coordinates:[[[126.5,33.5],[126.6,33.5],[126.6,33.6],[126.5,33.6],[126.5,33.5]]]};
   write(ad,'sea_accident.json.gz',{date:'2026-10-17',createdAt:'2026-10-17T15:00:00+09:00',collectedAt:checkedAt,v:'grid-v1',cells:[{i:0,id:'100',lat:33.55,lon:126.55,geometry}],frames:Object.fromEntries(slots.map(x=>[x.key,[[0,.001,'경계']]]))});
   const at=(clockIso,checked)=>{write(ad,'accident_status.json',{status:'ok',checkedAt:checked});const clock=()=>Date.parse(clockIso),st=createStore({dir:ad,dataDir,configDir,clientDir,clock});
     const m=M.createStore({risk:st,dir:ad,clock,stations:[],accidents:[],describe:()=>null});return{status:st.sources(true).accident.status,cells:m.unifiedFrame('accident',clockIso).cells.length};};
   try{
     const night=at('2026-10-18T01:12:00+09:00',checkedAt);a.equal(night.status,'ok','01:12 어제 16:10 확인 → 정상');a.ok(night.cells>0,'01:12 위험 예측 지도 칸이 비지 않음');
     a.deepEqual(at('2026-10-18T03:30:00+09:00',checkedAt),{status:'stale',cells:0},'03:30 오늘 판 없음 → 낡음 유지·칸 없음');
     a.equal(at('2026-10-18T01:12:00+09:00','2026-10-17T04:10:00+09:00').status,'stale','01:12 인데 어제 오전 판만 확인(15시 판 못 받음) → 낡음');
     a.equal(at('2026-10-17T16:30:00+09:00',checkedAt).status,'ok','당일 16:30 오늘 판 → 정상(종전 동작)');
   }finally{fs.rmSync(ad,{recursive:true,force:true});}},
 '손상 JSON은 missing과 구별한 error':a=>{fs.writeFileSync(path.join(dataDir,'weather_alerts.json'),'{bad');store.invalidate();a.equal(store.sources().warnings.status,'error');}
});}finally{fs.rmSync(root,{recursive:true,force:true});}
