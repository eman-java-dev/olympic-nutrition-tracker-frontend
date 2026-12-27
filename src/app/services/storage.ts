import { Injectable } from '@angular/core';
let uid = Date.now();
function nextId(){ return ++uid; }
@Injectable({ providedIn: 'root' })
export class StorageService {
  read<T>(key: string): T[] { const raw = localStorage.getItem(key); if(!raw) return []; try{return JSON.parse(raw) as T[];}catch{return[];} }
  write<T>(key: string, data: T[]): void { localStorage.setItem(key, JSON.stringify(data)); }
  upsert<T extends { id?: number }>(key: string, item: T): T {
    const list = this.read<T>(key);
    if (!item.id) {
      const created = { ...item, id: nextId() };
      list.unshift(created);
      this.write(key, list);
      return created;
    }
    const index = list.findIndex(row => row.id === item.id);
    if (index >= 0) list[index] = { ...list[index], ...item };
    this.write(key, list);
    return item;
  }

  remove(key: string, id: number): void {
    this.write(key, this.read<{ id?: number }>(key).filter(row => row.id !== id));
  }
}
