const assert=require('node:assert/strict');const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{const {load,THREE}=await createSceneLoader();const village=load('src/lib/scene/exterior/DistantVillage.ts').createDistantVillage(()=>0);
 const bodies=village.getObjectByName('distant-village-solid-houses'),footings=village.getObjectByName('distant-village-stone-footings');
 assert.equal(village.children.length,3,'42户仍只用屋体/石基/窗光三批次');
 const tint=bodies.geometry.getAttribute('villageWallTint');const stone=footings.geometry.getAttribute('villageWallTint');
 assert(tint.isInstancedBufferAttribute&&tint.count===42);assert.equal(stone.count,42);assert(Array.from(stone.array).every(x=>x===1),'石基保持中性色，不随木墙染色');
 const palettes=new Set();for(let i=0;i<42;i++)palettes.add([tint.getX(i),tint.getY(i),tint.getZ(i)].join(','));assert.equal(palettes.size,4);
 const p=bodies.geometry.attributes.position,c=bodies.geometry.attributes.color,n=bodies.geometry.attributes.normal;
 const boardColors=new Set();let snowVertices=0;
 for(let i=0;i<p.count;i++){
  if(Math.abs(p.getZ(i)-.5)<1e-6&&p.getY(i)<.65&&Math.abs(n.getZ(i))>.99&&Math.abs(p.getX(i))>.499&&c.getY(i)<.4)boardColors.add(c.getY(i).toFixed(6));
  if(c.getY(i)>=.4){snowVertices++;assert(c.getX(i)>.3&&c.getZ(i)>.3,'积雪顶点保留亮冷色');}
 }
 assert(boardColors.size>=8,'真实前墙分板的顶点明暗有细微变化');assert(snowVertices>=30,'实际雪顶和烟囱帽不会被墙色染色');
 const shader={vertexShader:THREE.ShaderLib.basic.vertexShader,fragmentShader:THREE.ShaderLib.basic.fragmentShader,uniforms:{}};
 bodies.material.onBeforeCompile(shader,{});assert(shader.vertexShader.includes('if (villageSurface > 0.5 && villageSurface < 1.5) vColor.rgb *= villageWallTint;'),'配色只应用于明确标记的木墙，不染色砖烟囱或石基');
 assert(shader.fragmentShader.includes('fogDensity * fogDensity * 0.49'),'新配色仍在共同空气雾层中');
 let lights=0;village.traverse(x=>{if(x.isLight)lights++;});assert.equal(lights,0);
 console.log(JSON.stringify({houses:bodies.count,batches:village.children.length,palettes:palettes.size,boardColors:boardColors.size,snowVertices,realtimeLights:lights}));
})().catch(e=>{console.error(e);process.exitCode=1});
