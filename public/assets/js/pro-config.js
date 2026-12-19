/* LetsRandomize 38E feature switches.
   Set enabled to false to hide every Pro surface and stop the sandbox mount.
   Per-surface flags turn one entry off without removing the code.
   phase1Gate only changes explanatory copy. Access to /pro-preview-sandbox/*
   is enforced by the Pages Function (PRO_PREVIEW_STAGE). This file cannot unlock it. */
window.LR_PRO_CONFIG = {
  enabled: false,
  phase1Gate: true,
  surfaces: {
    nav: true,
    home: true,
    tools: true,
    proPage: true,
    sandbox: true
  },
  dismissDays: 14
};
