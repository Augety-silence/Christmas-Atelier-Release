import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { packedGeometryPlugin } from './scripts/packed-geometry-plugin.mjs';

export default defineConfig({
  base: './',
  plugins: [packedGeometryPlugin()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  build: {
    target: 'es2022', sourcemap: false,
    rollupOptions: { output: { manualChunks(id) {
      const file = id.replaceAll('\\', '/');
      // 模型数据没有场景依赖，单独保留后，小幅场景修改不再重复下载模型。
      if (/\/src\/assets\/models\/home\/modern-(?:lounge|sofa|armchair|coffee-table|sideboard|ottoman|floor-lamp)\.json$/.test(file))
        return 'furniture-models';
      if (file.endsWith('/src/assets/keepsakes/pooh/sculpt.json')) return 'keepsake-models';
      if (file.includes('/node_modules/three/')) return 'three-runtime';
    } } },
  },
});
