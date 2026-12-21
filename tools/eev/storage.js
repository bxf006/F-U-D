(function (root) {
  'use strict';
  const DB_NAME = 'eev-opening';
  let connection = null;
  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      if (!root.indexedDB) { reject(new Error('此浏览器未提供 IndexedDB')); return; }
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('state')) db.createObjectStore('state', {keyPath: 'key'});
        if (!db.objectStoreNames.contains('history')) {
          const store = db.createObjectStore('history', {keyPath: 'id'});
          store.createIndex('createdAt', 'createdAt');
        }
      };
      request.onerror = () => reject(request.error || new Error('无法打开 IndexedDB'));
      request.onblocked = () => reject(new Error('数据库被其他页面占用，请关闭旧页面后刷新'));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = null; };
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  async function read(storeName, key) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const request = tx.objectStore(storeName).get(key);
      let result;
      request.onsuccess = () => { result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = tx.onabort = () => reject(tx.error || request.error || new Error('读取失败'));
    });
  }
  async function listHistory() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('history', 'readonly');
      const request = tx.objectStore('history').getAll();
      let records = [];
      request.onsuccess = () => { records = request.result; };
      tx.oncomplete = () => resolve(records.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)));
      tx.onerror = tx.onabort = () => reject(tx.error || request.error || new Error('历史读取失败'));
    });
  }
  async function write(storeNames, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('保存失败'));
      try { action(tx); } catch (error) { tx.abort(); reject(error); }
    });
  }
  async function commit(record, active) {
    // 更新历史与当前应用参数在同一事务中提交，保存失败时不会留下一半记录。
    await write(['history', 'state'], tx => {
      tx.objectStore('history').add(record);
      tx.objectStore('state').put({...active, key: 'active'});
    });
  }
  async function saveLocation(ambient, water, extra = {}) {
    await write(['state'], tx => tx.objectStore('state').put({key: 'location', ambient, water, ...extra}));
  }
  async function deleteHistory(id) {
    await write(['history'], tx => tx.objectStore('history').delete(id));
  }
  root.EEVStorage = Object.freeze({open, read, listHistory, commit, saveLocation, deleteHistory});
})(window);
