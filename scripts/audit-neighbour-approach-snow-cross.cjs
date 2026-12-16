const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const reportPath = 'docs/exploration/neighbour-approach-snow-cross-audit.json';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const files = ['src/lib/scene/world.ts', 'src/lib/scene/landscape.ts',
  'src/lib/scene/exterior/NeighbourApproachSnow.ts', 'src/lib/scene/exterior/NeighbourSnowSurface.ts',
  'src/lib/scene/exterior/SnowTrailBlend.ts', 'src/lib/scene/exterior/ExplorationWorld.ts'];
const fingerprints = () => Object.fromEntries(files.map(file => [file, hash(fs.readFileSync(file))]));

// 独立执行最终hook内的GLSL表达式：用TS AST解释向量运算，保留实际if与注释语义。
// 不复制模块的颜色、压实、粗糙度或凹凸混合公式。
const component = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };
const vectorOp = (a, b, operation) => Array.isArray(a) || Array.isArray(b)
  ? Array.from({ length: Array.isArray(a) ? a.length : b.length }, (_, i) => operation(Array.isArray(a) ? a[i] : a, Array.isArray(b) ? b[i] : b))
  : operation(a, b);
const builtins = {
  ReflectedLight: (...values) => values,
  vec2: (...values) => values.length === 1 && !Array.isArray(values[0]) ? [values[0], values[0]] : values.flat().slice(0, 2),
  vec3: (...values) => values.length === 1 && !Array.isArray(values[0]) ? [values[0], values[0], values[0]] : values.flat().slice(0, 3),
  vec4: (...values) => values.length === 1 && !Array.isArray(values[0]) ? [values[0], values[0], values[0], values[0]] : values.flat().slice(0, 4),
  clamp: (x, a, b) => vectorOp(vectorOp(x, a, Math.max), b, Math.min),
  smoothstep: (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); },
  mix: (a, b, t) => vectorOp(vectorOp(a, 1 - t, (x, y) => x * y), vectorOp(b, t, (x, y) => x * y), (x, y) => x + y),
  sin: Math.sin, abs: Math.abs, max: Math.max, min: Math.min,
};
const compile = text => {
  const javascript = text.replace(/^\s*#(?:include|ifdef|endif).*$/gm, '')
    .replace(/\b(?:float|vec[234]|ReflectedLight)\s+(\w+)\s*=/g, 'let $1 =');
  const source = ts.createSourceFile('hook-oracle.js', javascript, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  assert.equal(source.parseDiagnostics.length, 0, `GLSL片段必须可独立解释：${javascript}`);
  return initial => {
    const env = { ...initial };
    const property = (object, name) => Array.isArray(object) && [...name].every(c => c in component)
      ? name.length === 1 ? object[component[name]] : [...name].map(c => object[component[c]]) : object[name];
    const assign = (node, value) => {
      if (ts.isIdentifier(node)) { env[node.text] = value; return value; }
      assert(ts.isPropertyAccessExpression(node)); const object = evaluate(node.expression), name = node.name.text;
      if (Array.isArray(object) && [...name].every(c => c in component)) {
        [...name].forEach((c, i) => { object[component[c]] = Array.isArray(value) ? value[i] : value; });
      } else object[name] = value;
      return value;
    };
    const evaluate = node => {
      if (ts.isNumericLiteral(node)) return Number(node.text);
      if (ts.isIdentifier(node)) { assert(node.text in env || node.text in builtins, node.text); return env[node.text] ?? builtins[node.text]; }
      if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
      if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
      if (ts.isParenthesizedExpression(node)) return evaluate(node.expression);
      if (ts.isPropertyAccessExpression(node)) return property(evaluate(node.expression), node.name.text);
      if (ts.isPrefixUnaryExpression(node)) {
        const value = evaluate(node.operand);
        if (node.operator === ts.SyntaxKind.MinusToken) return vectorOp(value, -1, (x, y) => x * y);
        if (node.operator === ts.SyntaxKind.PlusToken) return value;
        if (node.operator === ts.SyntaxKind.ExclamationToken) return !value;
      }
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(source), args = node.arguments.map(evaluate);
        if (name === 'texture2D') return [...env._texel, 1];
        if (name === 'dHdxy_fwd') return env._derivative;
        assert(name in builtins, `不支持的GLSL调用：${name}`); return builtins[name](...args);
      }
      if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (operator === ts.SyntaxKind.EqualsToken) return assign(node.left, evaluate(node.right));
        const a = evaluate(node.left), b = evaluate(node.right);
        if (operator === ts.SyntaxKind.PlusEqualsToken) return assign(node.left, vectorOp(a, b, (x, y) => x + y));
        if (operator === ts.SyntaxKind.AsteriskEqualsToken) return assign(node.left, vectorOp(a, b, (x, y) => x * y));
        if (operator === ts.SyntaxKind.PlusToken) return vectorOp(a, b, (x, y) => x + y);
        if (operator === ts.SyntaxKind.MinusToken) return vectorOp(a, b, (x, y) => x - y);
        if (operator === ts.SyntaxKind.AsteriskToken) {
          if (Array.isArray(a) && a.length === 9 && Array.isArray(b) && b.length === 3)
            return [0, 1, 2].map(row => a[row] * b[0] + a[row + 3] * b[1] + a[row + 6] * b[2]);
          return vectorOp(a, b, (x, y) => x * y);
        }
        if (operator === ts.SyntaxKind.SlashToken) return vectorOp(a, b, (x, y) => x / y);
        if (operator === ts.SyntaxKind.GreaterThanToken) return a > b;
        if (operator === ts.SyntaxKind.LessThanToken) return a < b;
      }
      throw new Error(`不支持的GLSL表达式：${node.getText(source)}`);
    };
    const execute = statement => {
      if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations)
        env[declaration.name.text] = evaluate(declaration.initializer);
      else if (ts.isExpressionStatement(statement)) evaluate(statement.expression);
      else if (ts.isBlock(statement)) statement.statements.forEach(execute);
      else if (ts.isIfStatement(statement)) { if (evaluate(statement.expression)) execute(statement.thenStatement); else if (statement.elseStatement) execute(statement.elseStatement); }
      else if (!ts.isEmptyStatement(statement)) throw new Error(`不支持的GLSL语句：${statement.getText(source)}`);
    };
    source.statements.forEach(execute); return env;
  };
};
const block = (text, first, last) => {
  const start = text.indexOf(first), end = text.indexOf(last, start);
  assert(start >= 0 && end >= start, `缺少真实shader片段：${first}`);
  return text.slice(start, end + last.length);
};

(async () => {
  const sourceBefore = fingerprints(), { load, THREE } = await createSceneLoader();
  assert.equal(sourceBefore['src/lib/scene/exterior/NeighbourApproachSnow.ts'],
    'ab37a46fbd7b65c5ecc8f9bbb0bbc94fa20c46a2af7d33b73562a78f705e0885', '独立验收锁定owner最终版本');
  const world = load('src/lib/scene/landscape.ts').createLandscape();
  const near = world.root.getObjectByName('neighbour-snow-footpath');
  const main = world.root.getObjectByName('exploration-two-bank-walking-trails');
  const state = load('src/lib/scene/exterior/NeighbourApproachSnow.ts').applyNeighbourApproachSnow(near, main);
  const worldSource = fs.readFileSync('src/lib/scene/world.ts', 'utf8');
  assert.equal(worldSource.split('  applyNeighbourApproachSnow(neighbourTrail, creekTrail);').length - 1, 1);
  const shaderFor = material => {
    const shader = { uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
      vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    shader.uniforms.diffuse.value = material.color;
    material.onBeforeCompile.call(material, shader, {}); return shader;
  };
  const current = shaderFor(near.material), mainShader = shaderFor(main.material);
  const baselineNear = load('src/lib/scene/exterior/Neighbourhood.ts').createNeighbourhood(world.terrainHeight, world.snowMaterial)
    .getObjectByName('neighbour-snow-footpath');
  const baseline = shaderFor(baselineNear.material);
  const marker = 'vec3 snowTrailCenterDiffuse = diffuseColor.rgb;';
  const corePrefix = shader => shader.fragmentShader.slice(shader.fragmentShader.indexOf('vec4 diffuseColor = vec4( diffuse, opacity );'), shader.fragmentShader.indexOf(marker));
  const coreOf = shader => compile(corePrefix(shader))({ diffuse: shader.uniforms.diffuse.value.toArray(), opacity: 1,
    emissive: main.material.emissive.toArray() }).diffuseColor.slice(0, 3);
  const actualCore = coreOf(mainShader), inheritedCore = current.uniforms.neighbourApproachMainCoreColor.value.toArray();
  assert.deepEqual(inheritedCore, actualCore, '必须与真正当前主路map前core等价');
  assert(mainShader.fragmentShader.indexOf(marker) < mainShader.fragmentShader.indexOf('#include <map_fragment>'));
  const nearProgram = shader => compile(block(shader.fragmentShader, 'vec3 neighbourCenterDiffuse = diffuseColor.rgb;',
    'diffuseColor.rgb = mix(neighbourSnowDiffuse, neighbourCenterDiffuse, neighbourCompaction);'));
  const roughProgram = shader => compile(block(shader.fragmentShader, 'float neighbourSnowSurfaceRoughness = neighbourSnowRoughness;',
    shader === baseline ? 'roughnessFactor = mix(neighbourSnowSurfaceRoughness, roughness, neighbourCompaction);'
      : 'roughnessFactor = mix(neighbourSnowSurfaceRoughness, neighbourCenterRoughness, neighbourCompaction);'));
  const bumpProgram = shader => {
    const expression = shader.fragmentShader.match(/dHdxy_fwd\(\) \* ([\s\S]*?)\s*,\s*faceDirection/)[1];
    return compile(`float result = dHdxy_fwd() * ${expression};`);
  };
  const newMap = nearProgram(current), oldMap = nearProgram(baseline), newRough = roughProgram(current), oldRough = roughProgram(baseline);
  const newBump = bumpProgram(current), oldBump = bumpProgram(baseline);
  const mainCompact = compile(block(mainShader.fragmentShader, 'float snowTrailEdgeDistance =', 'clamp(snowTrailBlendEnabled, 0.0, 1.0));'));
  const mainColor = compile(block(mainShader.fragmentShader, 'diffuseColor.rgb = mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction);',
    'diffuseColor.rgb = mix(snowTrailDiffuse, snowTrailCenterDiffuse, snowTrailCompaction);'));
  const p = near.geometry.attributes.position, attr = near.geometry.attributes.neighbourApproachGrounding;
  const cross = near.geometry.attributes.neighbourTrailCross;
  const shade = (programs, row, fraction, enabled, texel, localTexel) => {
    const a = row * 2, b = a + 1, linear = (attribute, componentIndex) => attribute.getComponent(a, componentIndex) * (1 - fraction) + attribute.getComponent(b, componentIndex) * fraction;
    const env = { diffuseColor: [...near.material.color.toArray().map((v, i) => v * localTexel[i]), 1],
      vNeighbourTrailCross: [linear(cross, 0), linear(cross, 1)],
      vNeighbourTrailWorld: [linear(p, 0), linear(p, 1), linear(p, 2)],
      vNeighbourApproachGrounding: [linear(attr, 0), linear(attr, 1), linear(attr, 2)],
      neighbourSnowEnabled: 1, neighbourSnowColor: world.snowMaterial.color.toArray(), neighbourSnowMap: 1,
      neighbourSnowMapMatrix: world.snowMaterial.map.matrix.toArray(), neighbourApproachEnabled: enabled,
      neighbourApproachJoin: state.join, neighbourApproachCenterColor: near.material.color.toArray(),
      neighbourApproachMainCoreColor: actualCore, neighbourApproachMainRoughness: main.material.roughness,
      roughness: near.material.roughness, neighbourSnowRoughness: world.snowMaterial.roughness,
      texelRoughness: [.8, .73, .9, 1], _texel: texel, _derivative: world.snowMaterial.bumpScale,
    };
    const mapped = programs[0](env), rough = programs[1](mapped), bump = programs[2](rough);
    return { color: mapped.diffuseColor.slice(0, 3), compaction: mapped.neighbourCompaction,
      roughness: rough.roughnessFactor, bump: bump.result, front: mapped.neighbourFront };
  };
  const compare = (a, b) => {
    for (const key of ['color', 'compaction', 'roughness', 'bump']) assert.deepEqual(a[key], b[key], `实际最终shader ${key}等价`);
  };
  let disabled = 0, tail = 0, changedHead = 0;
  const texels = [[.37, .59, .83], [.91, .43, .62]], localTexel = [.81, .68, .92];
  for (const theme of ['chalet', 'alpine']) {
    world.setWorld(theme);
    for (let row = 0; row < 65; row++) for (const fraction of [0, .25, .5, .75, 1]) for (const texel of texels) {
      const prior = shade([oldMap, oldRough, oldBump], row, fraction, 0, texel, localTexel);
      const off = shade([newMap, newRough, newBump], row, fraction, 0, texel, localTexel);
      compare(off, prior); disabled++;
      const on = shade([newMap, newRough, newBump], row, fraction, 1, texel, localTexel);
      if (row >= 16) { assert.equal(on.front, 0); compare(on, prior); tail++; }
      else if (JSON.stringify(on.color) !== JSON.stringify(prior.color)) changedHead++;
    }
  }
  assert(changedHead > 0);
  const mainPosition = main.geometry.attributes.position, mainCross = main.geometry.attributes.snowTrailCross, index = main.geometry.index;
  const realMainCross = (x, z) => {
    for (let offset = 3072; offset < index.count; offset += 3) {
      const ids = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
      const q = ids.map(i => [mainPosition.getX(i), mainPosition.getZ(i)]), [a, b, c] = q;
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d;
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      return [0, 1].map(componentIndex => [u, v, 1 - u - v].reduce((sum, w, i) => sum + w * mainCross.getComponent(ids[i], componentIndex), 0));
    }
    throw new Error('首行样本必须落在真实主路三角面');
  };
  let cap = 0, wrongTexelNegative = 0;
  world.setWorld('chalet');
  for (let sample = 0; sample <= 64; sample++) for (const texel of texels) {
    const fraction = sample / 64, x = p.getX(0) * (1 - fraction) + p.getX(1) * fraction, z = p.getZ(0) * (1 - fraction) + p.getZ(1) * fraction;
    const mainEnv = mainCompact({ vSnowTrailCross: realMainCross(x, z), vSnowTrailWorld: [x, 0, z], snowTrailBlendEnabled: 1 });
    assert.equal(mainEnv.snowTrailCompaction, 1);
    const expected = mainColor({ ...mainEnv, diffuseColor: [0, 0, 0, 1], snowTrailCenterDiffuse: actualCore,
      snowTrailDiffuse: world.snowMaterial.color.toArray().map((v, i) => v * texel[i]) }).diffuseColor.slice(0, 3);
    const result = shade([newMap, newRough, newBump], 0, fraction, 1, texel, localTexel);
    assert.equal(result.compaction, 1); assert.deepEqual(result.color, expected);
    assert.equal(result.bump, .001); assert.equal(result.roughness, main.material.roughness);
    assert.notDeepEqual(result.color, actualCore.map((v, i) => v * texel[i])); wrongTexelNegative++; cap++;
  }
  const originalMainHook = main.material.onBeforeCompile;
  const moduleSource = fs.readFileSync('src/lib/scene/exterior/NeighbourApproachSnow.ts', 'utf8');
  const oldFragmentLine = moduleSource.split('\n').find(line => line.startsWith('  const fragment = shader.fragmentShader.replace('));
  assert(oldFragmentLine);
  const flowGuard = "  if (/\\b(?:if|for|while|switch)\\s*\\(/.test(prefix))\n"
    + "    throw new Error('主路core前置控制流不受支持，无法按常量RGB顺序解释');\n";
  assert(moduleSource.includes(flowGuard));
  const legacySource = moduleSource.replace(oldFragmentLine, '  const fragment = shader.fragmentShader;')
    .replace(flowGuard, '') + '\nexport { mainCoreColor as independentLegacyCoreColor };\n';
  const legacy = {};
  vm.runInNewContext(ts.transpileModule(legacySource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports: legacy, Float32Array, require: name => { assert.equal(name, 'three'); return THREE; } });
  assert.deepEqual(legacy.independentLegacyCoreColor(main, {}).toArray(), actualCore);
  const probes = [
    ['triplet_multiply', 'diffuseColor.rgb *= vec3(0.8, 0.9, 0.7);'],
    ['scalar_multiply', 'diffuseColor.rgb *= vec3(.8);'],
    ['triplet_assign', 'diffuseColor.rgb = vec3(.25, .45, .65);'],
    ['triplet_add', 'diffuseColor.rgb += vec3(.03, .02, .01);'],
    ['sequential_constants', 'diffuseColor.rgb = vec3(2.5e-1, .45, .65);\ndiffuseColor.rgb *= vec3(.8, .9, .7);\ndiffuseColor.rgb += vec3(.01);'],
    ['line_comment', '// diffuseColor.rgb *= vec3(.5);'],
    ['block_comment', '/* diffuseColor.rgb *= vec3(.5); */'],
    ['false_branch', 'if (false) { diffuseColor.rgb *= vec3(.5); }'],
  ];
  const parserCases = [], findings = [], legacyNegativeCases = [];
  try {
    for (const [name, insertion] of probes) {
      main.material.onBeforeCompile = function(shader, renderer) {
        originalMainHook.call(this, shader, renderer); shader.fragmentShader = shader.fragmentShader.replace(marker, `${insertion}\n${marker}`);
      };
      const expected = coreOf(shaderFor(main.material)); let actual, error;
      try { actual = shaderFor(near.material).uniforms.neighbourApproachMainCoreColor.value.toArray(); } catch (value) { error = String(value.message); }
      const equal = actual && actual.every((v, i) => v === expected[i]);
      const boundaryCase = ['line_comment', 'block_comment', 'false_branch'].includes(name);
      const acceptable = equal || (boundaryCase && Boolean(error));
      parserCases.push({ name, insertion, expectedCoreFromActualGlslAst: expected, actualInheritedCore: actual, rejected: error, acceptable });
      if (!acceptable) findings.push({ name, detail: 'mainCoreColor把注释或不执行的控制流内常量当作真实前置变色；应正确处理或明确拒绝，不能假等价。' });
      if (boundaryCase) {
        const wrong = legacy.independentLegacyCoreColor(main, {}).toArray();
        assert.notDeepEqual(wrong, expected, '仅回退注释剥离与控制流拒绝必须复现旧错误');
        legacyNegativeCases.push({ name, expectedFromActualGlslAst: expected, wrongInheritedCore: wrong,
          maxColorError: Math.max(...wrong.map((v, i) => Math.abs(v - expected[i]))), currentCorrectOrRejected: acceptable });
      }
    }
    for (const insertion of ['diffuseColor.rgb = pow(diffuseColor.rgb, vec3(.9));', 'diffuseColor.r *= .8;', 'diffuseColor.rgb *= vec3(1e999);']) {
      main.material.onBeforeCompile = function(shader, renderer) { originalMainHook.call(this, shader, renderer); shader.fragmentShader = shader.fragmentShader.replace(marker, `${insertion}\n${marker}`); };
      assert.throws(() => shaderFor(near.material), /常量|有限/);
    }
  } finally { main.material.onBeforeCompile = originalMainHook; }
  state.setEnabled(false); assert.equal(current.uniforms.neighbourApproachEnabled.value, 0);
  state.setEnabled(true); assert.equal(current.uniforms.neighbourApproachEnabled.value, 1);
  const sourceAfter = fingerprints(); assert.deepEqual(sourceBefore, sourceAfter);
  const report = { ok: findings.length === 0, currentProductionHookPass: true, parserBoundaryPass: findings.length === 0,
    sourceBefore, sourceAfter, sameSources: true, actualLandscapeFactoryAndModuleExecuted: true,
    createWorldSourceMountVerified: true, createWorldFactoryIndependentlyExecuted: false,
    oracle: '真实最终GLSL片段转为TS AST后解释向量运算、赋值与if；保留注释语义，不手写候选混合公式。纹理采样由两组非白texel提供。',
    actualCurrentMainCoreBeforeMap: actualCore, inheritedCurrentMainCore: inheritedCore,
    actualMainMarkerBeforeMap: true, nonWhiteTexels: texels, localMapTexel: localTexel,
    disabled: { samples: disabled, actualColorCompactionRoughnessBumpExactlyEquivalentInJs: true, gpuBitwiseVerified: false },
    tail: { samples: tail, fromRow: 16, actualColorCompactionRoughnessBumpExactlyEquivalentInJs: true },
    enabledHeadChangedSamples: changedHead, cap: { samples: cap, fullFirstRowActualMainTrianglesVerified: true,
      actualMainAndCandidateCoreOne: true, colorMatchesMainBeforeMap: true, bump: .001 },
    wrongCoreMultipliedByTexelNegativeCases: wrongTexelNegative, parserCases, unsupportedPowChannelAndNonFiniteRejected: true, findings,
    legacyParserNegative: { reconstructedSourceSha256: hash(legacySource),
      reconstruction: '仅移除注释剥离与prefix控制流拒绝，保留其余当前解析与道路模块；显式导出原私有函数供独立负例调用。',
      actualCurrentDefaultHookSameAsLegacy: true, cases: legacyNegativeCases },
    gpuCompiled: false, browserRun: false, finalDistVisualAccepted: false,
    limitation: '当前标准主路hook通过；parserCases单列注释/控制流边界。数值解释不等价于GPU像素或动态视觉。',
    scriptSha256: hash(fs.readFileSync(__filename)), command: 'node scripts/audit-neighbour-approach-snow-cross.cjs' };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, report: reportPath, currentProductionHookPass: true, disabled, tail, cap,
    parserCases: parserCases.length, findings, sameSources: true }));
  if (findings.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
