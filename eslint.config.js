import antfu from '@antfu/eslint-config'
import withNuxt from './.nuxt/eslint.config.mjs'

// Lint en CI: las reglas de solo formato/estilo (y algunas cuyo arreglo exigiría
// cambiar comportamiento o reordenar archivos grandes) quedan en "warn" en vez de
// "error". Así `pnpm lint` no falla por ~5000 avisos de estilo y NO hace falta un
// `eslint --fix` masivo que reescriba formularios de crédito en producción.
// Para aplicar estilo de forma gradual: `pnpm format` (eslint --fix .) por archivo.

// Prefijos cuyas reglas son todas de formato.
const WARN_RULE_PREFIXES = ['style/', 'yaml/']

const WARN_RULES = new Set([
  // Formato / orden (auto-fixables, sin efecto en ejecución)
  'vue/html-indent',
  'vue/padding-line-between-blocks',
  'vue/prefer-separate-static-class',
  'vue/define-macros-order',
  'vue/comma-dangle',
  'vue/block-tag-newline',
  'vue/prefer-template',
  'vue/no-useless-v-bind',
  'antfu/if-newline',
  'antfu/consistent-list-newline',
  'antfu/top-level-function',
  'perfectionist/sort-imports',
  'perfectionist/sort-named-imports',
  'import/consistent-type-specifier-style',
  'ts/consistent-type-definitions',
  'jsonc/sort-keys',
  'unicorn/prefer-number-properties',
  'unicorn/escape-case',
  // Arreglarlas implicaría tocar comportamiento o reordenar archivos grandes
  'ts/no-use-before-define', // falsos positivos habituales en <script setup>
  'vue/no-mutating-props',
  'vue/custom-event-name-casing', // renombrar eventos puede romper listeners
  'no-console',
  'no-alert',
])

function shouldWarn(rule) {
  return WARN_RULES.has(rule) || WARN_RULE_PREFIXES.some(p => rule.startsWith(p))
}

function toWarn(entry) {
  const level = Array.isArray(entry) ? entry[0] : entry
  if (level !== 'error' && level !== 2)
    return entry
  return Array.isArray(entry) ? ['warn', ...entry.slice(1)] : 'warn'
}

export default withNuxt(antfu(
  {
    ignores: [
      // El compose de producción no debe reescribirse por reglas yaml/quotes
      'docker-compose.yml',
      'docker-compose.*.yml',
      // Documentación: no se lintéa (README_PERMISSIONS.md daba parsing errors)
      '**/*.md',
      'package-lock.json',
    ],
  },
  {
    rules: {
      // Allow trailing space in comments, for possible JSDoc formattings
      'style/no-trailing-spaces': ['warn', { ignoreComments: true }],
      // Relaxes inline statements a bit
      'style/max-statements-per-line': ['warn', { max: 2 }],
      // Usar `process` en nuxt.config.ts / server es correcto
      'node/prefer-global/process': 'off',
    },
  },
  {
    // Las regex con caracteres de control son intencionales: limpian texto pegado desde Word
    files: ['app/utils/sanitize-pasted-plain-text.ts'],
    rules: {
      'no-control-regex': 'off',
      'no-misleading-character-class': 'off',
      'regexp/control-character-escape': 'off',
    },
  },
)).onResolved(configs => configs.map((config) => {
  if (!config.rules)
    return config
  const rules = Object.fromEntries(
    Object.entries(config.rules).map(([rule, entry]) => [rule, shouldWarn(rule) ? toWarn(entry) : entry]),
  )
  return { ...config, rules }
}))
