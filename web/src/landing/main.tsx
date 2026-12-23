import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import { End, Hero, Nav } from './Hero';
import { Reel } from './Reel';
import { How, Limits, Teams } from './Rest';
import { Shift } from './Shift';
import { Story } from './Story';

createRoot(document.getElementById('root')!).render(
  <StrictMode><Nav /><main><Hero /><Reel /><Story /><How /><Shift /><Teams /><Limits /></main><End /></StrictMode>,
);
