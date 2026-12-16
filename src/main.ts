import './assets/main.css'

import { config } from '@fortawesome/fontawesome-svg-core'

import { createApp } from 'vue'
import App from './App.vue'
import { i18n } from './i18n'

// follow the system theme, also when it changes while the page is open
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.documentElement.classList.toggle('dark', darkScheme.matches)
applyTheme()
darkScheme.addEventListener('change', applyTheme)

// main.css imports the Font Awesome styles in a layer below Tailwind CSS: without this, Font
// Awesome also adds them outside any layer, where they win over the size classes (h-5, size-5)
config.autoAddCss = false

createApp(App).use(i18n).mount('#app')
