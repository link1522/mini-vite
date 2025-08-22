import type { Plugin } from './src/types.js';

function bannerPlugin(text: string): Plugin {
  return {
    name: 'example:banner',
    async transform(code, id) {
      if (id.endsWith('.js') || id.endsWith('.ts')) {
        return `// ${text}\n` + code;
      }
      return null;
    }
  };
}

export default {
  plugins: [bannerPlugin('Injected by mini-vite plugin ✨')]
};
