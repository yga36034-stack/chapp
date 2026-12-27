import type { Config } from 'tailwindcss';
import { colors } from '../../packages/ui-tokens/src';

export default {
  content: ['./app/**/*.tsx', './components/**/*.tsx'],
  theme: { extend: { colors } },
} satisfies Config;
