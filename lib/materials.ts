import * as THREE from 'three';

/** Shared materials: one instance per look, reused everywhere. */
let cache: ReturnType<typeof make> | null = null;

function make() {
  return {
    titanium: new THREE.MeshStandardMaterial({ color: '#8E9AAA', metalness: 0.85, roughness: 0.38 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: '#1a2130', metalness: 0.75, roughness: 0.42 }),
    graphite: new THREE.MeshStandardMaterial({ color: '#10141e', metalness: 0.2, roughness: 0.75 }),
    obsidian: new THREE.MeshStandardMaterial({ color: '#151C2B', metalness: 0.35, roughness: 0.55 }),
    ceramic: new THREE.MeshStandardMaterial({ color: '#d9dee6', metalness: 0, roughness: 0.32 }),
    polymer: new THREE.MeshStandardMaterial({ color: '#232b3b', metalness: 0, roughness: 0.85 }),
    acrylic: new THREE.MeshPhysicalMaterial({
      color: '#cfeff0',
      metalness: 0,
      roughness: 0.08,
      transmission: 0.9,
      thickness: 0.4,
      transparent: true,
      opacity: 0.55,
      ior: 1.45,
    }),
    frosted: new THREE.MeshPhysicalMaterial({
      color: '#bfe9e2',
      roughness: 0.55,
      transmission: 0.6,
      thickness: 0.6,
      transparent: true,
      opacity: 0.7,
    }),
    iridescent: new THREE.MeshPhysicalMaterial({
      color: '#c9b8ff',
      metalness: 0.6,
      roughness: 0.18,
      iridescence: 1,
      iridescenceIOR: 1.6,
      
    }),
  };
}

export function mats() {
  if (!cache) cache = make();
  return cache;
}

/** Standard (Western) colour scheme: white opposite yellow, green opposite blue, red opposite orange. */
export const STICKER: Record<string, string> = {
  // the original classic cube colours (Andrew's pick, 2026-11-30); the red leans warm so the cool
  // room light can't push it toward pink
  U: '#F4F6F8', // white
  D: '#FFD000', // yellow
  F: '#00B050', // green
  B: '#0046AD', // blue
  R: '#E0200A', // red
  L: '#FF6A00', // orange
};

/** Obsidian black titanium for the cube body (Andrew's palette). */
export const CUBE_BODY = '#030304';
