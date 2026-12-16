export const WIDTH=1920, HEIGHT=1080, FPS=60, DURATION=40;
export const SHOTS=[
 {
  "id": "snow-home",
  "duration": 4,
  "zone": "exterior",
  "to": [
   1,
   3.6,
   11.8
  ],
  "lookFrom": [
   2.4,
   2,
   -2.8
  ],
  "lookTo": [
   3,
   2,
   -2.8
  ],
  "fov": 43,
  "title": "雪夜里的木屋",
  "line": "把回忆，安放进一间冬夜木屋",
  "from": [
   1.7,
   4,
   13.6
  ]
 },
 {
  "id": "warm-porch",
  "duration": 3,
  "zone": "exterior",
  "to": [
   5.3,
   1.7,
   -0.05
  ],
  "lookFrom": [
   5.6,
   1.6,
   -2.55
  ],
  "lookTo": [
   5.6,
   1.4,
   -2.55
  ],
  "fov": 45,
  "doorOpen": true,
  "title": "沿着暖光，走进家",
  "line": "门廊、木门，还有等你回来的灯光",
  "from": [
   5.6,
   1.8,
   0.25
  ]
 },
 {
  "id": "living-room",
  "duration": 5,
  "zone": "interior",
  "to": [
   -0.45,
   1.8,
   2.65
  ],
  "lookFrom": [
   -2.7,
   1.1,
   -1.8
  ],
  "lookTo": [
   -2.65,
   1.12,
   -2.1
  ],
  "fov": 60,
  "title": "一间可以慢慢看的家",
  "line": "木地板、柔软的沙发，与壁炉里的柴火",
  "from": [
   0,
   1.8,
   3.4
  ]
 },
 {
  "id": "sofa",
  "duration": 4,
  "zone": "interior",
  "to": [
   0.05,
   1,
   -0.5
  ],
  "lookFrom": [
   -2.6,
   0.58,
   0.65
  ],
  "lookTo": [
   -2.6,
   0.58,
   0.65
  ],
  "fov": 57,
  "title": "窝进沙发，把冬夜放慢",
  "line": "柔软的靠垫，和陪在身边的小熊",
  "from": [
   0.15,
   1.05,
   -0.55
  ]
 },
 {
  "id": "study-desk",
  "duration": 4,
  "zone": "interior",
  "from": [
   1.2,
   1.7,
   -0.05
  ],
  "to": [
   1.4,
   1.6,
   -0.35
  ],
  "lookFrom": [
   1.8,
   1.02,
   -3.05
  ],
  "lookTo": [
   1.8,
   1.02,
   -3.05
  ],
  "fov": 62,
  "title": "一张桌子，装下日常",
  "line": "书本、电脑与热饮，陪我们度过日常"
 },
 {
  "id": "rattan-chair",
  "duration": 2,
  "zone": "interior",
  "from": [
   1.15,
   1.65,
   -0.3
  ],
  "to": [
   1.35,
   1.55,
   -0.25
  ],
  "lookFrom": [
   3,
   0.65,
   1.25
  ],
  "lookTo": [
   3,
   0.65,
   1.25
  ],
  "fov": 56,
  "title": "给自己一个舒服的角落",
  "line": "藤编的弧线，托住柔软的坐垫"
 },
 {
  "id": "photo-wall",
  "duration": 4,
  "zone": "interior",
  "to": [
   2.15,
   1.9,
   -2.55
  ],
  "lookFrom": [
   2.2,
   2.17,
   -4.42
  ],
  "lookTo": [
   2.2,
   2.17,
   -4.42
  ],
  "fov": 52,
  "title": "五十张照片，五十段回忆",
  "line": "轻点照片墙，直达那一页回忆",
  "from": [
   2.2,
   1.85,
   -2.56
  ]
 },
 {
  "id": "keepsake",
  "duration": 3,
  "zone": "interior",
  "to": [
   3.92,
   1.64,
   -1.17
  ],
  "lookFrom": [
   5.568,
   1.621,
   -0.892
  ],
  "lookTo": [
   5.568,
   1.621,
   -0.892
  ],
  "fov": 52,
  "inspect": "pooh-crystal-keepsake",
  "inspectSweep": 0.64,
  "title": "收藏值得珍惜的小事",
  "line": "把礼物与纪念，都留在身边",
  "from": [
   3.95,
   1.66,
   -1.15
  ]
 },
 {
  "id": "basement-desk",
  "duration": 3,
  "zone": "basement",
  "from": [
   1.9,
   1.65,
   2.65
  ],
  "to": [
   2.2,
   1.5,
   2.55
  ],
  "lookFrom": [
   3.9,
   1.0,
   2.52
  ],
  "lookTo": [
   3.9,
   1.0,
   2.52
  ],
  "fov": 58,
  "title": "楼下，值得纪念的时光",
  "line": "在安静的书桌旁，重温熟悉的片段"
 },
 {
  "id": "cinema",
  "duration": 4,
  "zone": "basement",
  "to": [
   -1.65,
   1.8,
   -0.7
  ],
  "lookFrom": [
   -3.75,
   2.45,
   5.949
  ],
  "lookTo": [
   -3.75,
   2.55,
   5.949
  ],
  "fov": 65,
  "title": "值得纪念的时光",
  "line": "让珍惜的片段，投映在家的墙上",
  "from": [
   -1.4,
   1.78,
   -1.05
  ]
 },
 {
  "id": "home-again",
  "duration": 4,
  "zone": "exterior",
  "to": [
   2.3,
   3.6,
   13
  ],
  "lookFrom": [
   2.8,
   2.1,
   -3.6
  ],
  "lookTo": [
   2.8,
   2.1,
   -3.6
  ],
  "fov": 43,
  "title": "Christmas Atelier",
  "line": "让回忆，在冬夜里发光",
  "from": [
   3,
   3.2,
   11.5
  ]
 }
];
let start=0;for(const shot of SHOTS){shot.start=start;start+=shot.duration;Object.freeze(shot)}
export const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
const mix=(a,b,p)=>a.map((v,i)=>v+(b[i]-v)*p);
export function sample(time){
 const t=Math.min(DURATION,Math.max(0,Number.isFinite(time)?time:0));
 const shot=SHOTS.find(s=>t<s.start+s.duration)??SHOTS.at(-1);
 const local=t-shot.start,progress=smooth(local/shot.duration);
 return {...shot,shotId:shot.id,local,position:mix(shot.from,shot.to,progress),target:mix(shot.lookFrom,shot.lookTo,progress),shotProgress:progress,inspectYaw:(progress-.5)*(shot.inspectSweep??0),fade:1-Math.min(smooth(local/.22),smooth((shot.duration-local)/.22))};
}
