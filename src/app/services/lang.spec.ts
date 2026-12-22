import { TestBed } from '@angular/core/testing';
import { LangService } from './lang';

describe('Language preferences', () => {
  it('starts in English and can switch to French without storage', () => {
    const initial = document.documentElement.lang;
    const blocked = spyOnProperty(window, 'localStorage', 'get').and.callFake(() => {
      throw new DOMException('Storage blocked for regression test', 'SecurityError');
    });
    try {
      const service = TestBed.inject(LangService);
      expect(service.lang()).toBe('en');
      service.setLang('fr');
      expect(service.lang()).toBe('fr');
      expect(document.documentElement.lang).toBe('fr');
    } finally {
      blocked.and.callThrough();
      document.documentElement.lang = initial;
    }
  });
});
