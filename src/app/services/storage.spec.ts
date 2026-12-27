import { StorageService } from './storage';

describe('Offline record storage', () => {
  it('creates, merges and removes the selected item only', () => {
    const store = new StorageService();
    const key = 'phase6-test-' + Date.now();
    try {
      const first = store.upsert<{id?: number; name: string; age?: number}>(key, {name:'Sam',age:26});
      const second = store.upsert<{id?: number; name: string}>(key, {name:'Lou'});
      store.upsert(key, {id:first.id, name:'Alex'});
      expect(store.read(key)).toEqual([second,{ ...first, name:'Alex' }]);
      store.remove(key, first.id!);
      expect(store.read(key)).toEqual([second]);
    } finally { localStorage.removeItem(key); }
  });
});
