import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/manrope';
import './styles/main.css';
import { App } from './app.ts';
import { readConfig } from './config.ts';

const app = new App(readConfig());
app.start();
if (import.meta.env.DEV) Object.assign(window, { app });
