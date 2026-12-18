import { PREFIX } from './Prefix';

export async function getStaticAssetByPath(path: string) {
  const res = await fetch(path);
  // If fetch fails, return undefined to indicate that the asset was not found
  if (!res.ok) {
    return undefined;
  }
  const text = await res.text();

  // SPA hosts can serve index.html with HTTP 200 for a missing asset.
  if (/^\s*(?:<!doctype html>\s*)?<html\s+data-revisit-app-shell(?=[\s=>])/i.test(text)) {
    return undefined;
  }
  return text;
}

// The startup preview's text, so the live trial can render it without a second
// request when it takes over the page.
let startupAsset: { path: string; text: string } | undefined;

export function rememberStartupAsset(path: string, text: string) {
  startupAsset = { path, text };
}

export function peekStartupAsset(path: string) {
  return startupAsset?.path === path ? startupAsset.text : undefined;
}

export async function getJsonAssetByPath(path: string) {
  const res = await fetch(path.startsWith('http') ? path : `${PREFIX}${path}`);
  if (!res.ok) return undefined;

  let data;
  try {
    data = await res.json();
  } catch (error) {
    console.error('Invalid JSON:', error);
  }

  return data;
}
