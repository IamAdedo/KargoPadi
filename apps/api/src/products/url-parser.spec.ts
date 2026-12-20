import { describe, expect, it } from 'vitest';
import {
  detectPlatform,
  extractItemId,
  extractUrlFromText,
  isShortLink,
  normalizeMarketplaceUrl,
} from './url-parser.js';

describe('url-parser', () => {
  it('detects the marketplace platform from the hostname', () => {
    expect(detectPlatform('https://item.taobao.com/item.htm?id=123')).toBe('TAOBAO');
    expect(detectPlatform('https://detail.tmall.com/item.htm?id=456')).toBe('TMALL');
    expect(detectPlatform('https://detail.1688.com/offer/789.html')).toBe('ALIBABA_1688');
    expect(detectPlatform('https://example.com/product')).toBeNull();
  });

  it('extracts item ids from query strings and paths', () => {
    expect(extractItemId(new URL('https://item.taobao.com/item.htm?id=123456'))).toBe('123456');
    expect(extractItemId(new URL('https://detail.tmall.com/item.htm?id=987'))).toBe('987');
    expect(extractItemId(new URL('https://detail.1688.com/offer/555666.html'))).toBe('555666');
    expect(extractItemId(new URL('https://detail.1688.com/page.htm?offerId=42'))).toBe('42');
    expect(extractItemId(new URL('https://item.taobao.com/item.htm'))).toBeNull();
  });

  it('recognises short links', () => {
    expect(isShortLink('https://m.tb.cn/h.abc123')).toBe(true);
    expect(isShortLink('https://qr.1688.com/s/xyz')).toBe(true);
    expect(isShortLink('https://item.taobao.com/item.htm?id=1')).toBe(false);
  });

  it('pulls the first URL out of a share snippet', () => {
    const snippet = '【淘宝】好物推荐 https://m.tb.cn/h.abc123 复制打开手淘';
    expect(extractUrlFromText(snippet)).toBe('https://m.tb.cn/h.abc123');
    expect(extractUrlFromText('no link here')).toBeNull();
  });

  it('normalizes raw URLs and share snippets', () => {
    expect(normalizeMarketplaceUrl('https://detail.1688.com/offer/1.html')?.platform).toBe(
      'ALIBABA_1688',
    );
    const fromSnippet = normalizeMarketplaceUrl('看看这个 https://item.taobao.com/item.htm?id=9 好物');
    expect(fromSnippet?.platform).toBe('TAOBAO');
    expect(fromSnippet?.url.searchParams.get('id')).toBe('9');
    expect(normalizeMarketplaceUrl('https://example.com')).toBeNull();
    expect(normalizeMarketplaceUrl('not a url')).toBeNull();
  });
});
