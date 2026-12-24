/**
 * オリジンの秘密の値の形式（ADR-0010 の追記）。API の層（presentation）・設定（runtime）・秘密の読み出し（infrastructure）が、
 * 同じ形式で検証するため、どの層にも属さない、ここに置く。
 */

/** 秘密の値の形式（英数字 32〜128 文字。IaC の自動生成は、英数字 64 文字）。設定・Secrets Manager から読んだ値の検証に使う。 */
export const ORIGIN_SECRET_PATTERN = /^[A-Za-z0-9]{32,128}$/;
