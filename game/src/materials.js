// materials.js — the sandbox's building materials. Each one has a density
// (how heavy it feels), friction, bounciness and a look: a base colour plus
// a texture kind the renderer draws procedurally. No image files needed.
'use strict';

const MATERIALS = {
  wood: {
    name: 'Wood', density: 0.0012, friction: 0.6, restitution: 0.08,
    color: '#b07a3e', dark: '#8a5c28', light: '#d09a58', texture: 'grain',
    blurb: 'Light, grippy, easy to stack',
  },
  steel: {
    name: 'Steel', density: 0.0040, friction: 0.35, restitution: 0.15,
    color: '#7d8a99', dark: '#55606e', light: '#aab6c4', texture: 'rivets',
    blurb: 'Heavy and stiff — great beams',
  },
  rubber: {
    name: 'Rubber', density: 0.0009, friction: 0.95, restitution: 0.62,
    color: '#3d3a4a', dark: '#26232e', light: '#5a5568', texture: 'dots',
    blurb: 'Bouncy, grips like a tyre',
  },
  stone: {
    name: 'Stone', density: 0.0055, friction: 0.8, restitution: 0.02,
    color: '#8f8b82', dark: '#6b675e', light: '#b0aa9e', texture: 'speckle',
    blurb: 'The weight — use it to test a build',
  },
  glass: {
    name: 'Glass', density: 0.0015, friction: 0.2, restitution: 0.25,
    color: '#9fd4e0', dark: '#6aa8b8', light: '#d2eef5', texture: 'shine',
    blurb: 'Slippery and light, slides off',
  },
  foam: {
    name: 'Foam', density: 0.00035, friction: 0.5, restitution: 0.45,
    color: '#e8b23a', dark: '#c78f1d', light: '#f5cd6a', texture: 'dots',
    blurb: 'Feather-light filler blocks',
  },
};

function materialOf(name) { return MATERIALS[name] || MATERIALS.wood; }
