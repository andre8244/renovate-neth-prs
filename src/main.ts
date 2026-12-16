import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import { i18n } from './i18n'

// follow the system theme, also when it changes while the page is open
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.documentElement.classList.toggle('dark', darkScheme.matches)
applyTheme()
darkScheme.addEventListener('change', applyTheme)

createApp(App).use(i18n).mount('#app')
