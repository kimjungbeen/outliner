// 이 브라우저에 기억하기 (localStorage) — 저장이 막힌 환경 · 망가진 값이어도 예외 없이 기본값으로 이어 가요

/** 글 그대로 */
export const readLocal = (key, fallback = null) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
export const writeLocal = (key, value) => { try { localStorage.setItem(key, value); } catch { /* 이번만 */ } };
/** JSON으로 */
export const readJson = (key, fallback = null) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
export const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 이번만 */ } };
export const dropLocal = (key) => { try { localStorage.removeItem(key); } catch { /* 없어도 돼요 */ } };
