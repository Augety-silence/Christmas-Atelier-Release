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
  "duration": 4,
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
  "id": "table-album",
  "duration": 5,
  "zone": "interior",
  "to": [
   -1.8,
   1.12,
   -2.2
  ],
  "lookFrom": [
   -2.6,
   0.59,
   -1.25
  ],
  "lookTo": [
   -2.7,
   0.6,
   -1.3
  ],
  "fov": 46,
  "title": "一杯热饮，一本相册",
  "line": "从桌上的封面，翻开我们的照片",
  "from": [
   -1.48,
   1.25,
   -2.35
  ]
 },
 {
  "id": "photo-wall",
  "duration": 5,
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
  "duration": 4,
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
  "id": "projector",
  "duration": 2,
  "zone": "basement",
  "to": [
   -0.7,
   1.5,
   -3.12
  ],
  "lookFrom": [
   -1.9,
   0.98,
   -4.1
  ],
  "lookTo": [
   -1.9,
   0.98,
   -4.1
  ],
  "fov": 48,
  "title": "楼下，还有一场电影",
  "line": "床头的投影仪，点亮另一段冬夜",
  "from": [
   -0.8,
   1.6,
   -3
  ]
 },
 {
  "id": "cinema",
  "duration": 5,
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
  "title": "把电影，投进我们的家",
  "line": "地下室的墙面投影，陪我们看完这个冬夜",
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
