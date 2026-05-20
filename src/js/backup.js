import { Filesystem, Directory } from '@capacitor/filesystem';

// ── EXPORT ───────────────────────────────────────────
export async function exportTasks(tasks) {
  const content = JSON.stringify({ tasks, exportedAt: new Date().toISOString() }, null, 2);
  try {
    const result = await Filesystem.writeFile({
      path: '5moremins-backup.json',
      data: content,
      directory: Directory.Documents,
      encoding: 'utf8'
    });
    console.log('Saved to:', result.uri);
    alert('Saved to: ' + result.uri);
  } catch (e) {
    console.error('Export failed:', e);
    alert('Export failed: ' + e.message);
  }
}

// ── IMPORT ───────────────────────────────────────────
export async function importTasks(onImport) {
  try {
    const result = await Filesystem.readFile({
      path: '5moremins-backup.json',
      directory: Directory.Documents,
      encoding: 'utf8'
    });
    const data = JSON.parse(result.data);
    if (data.tasks) {
      onImport(data.tasks);
      alert('Tasks restored successfully!');
    }
  } catch (e) {
    console.error('Import failed:', e);
    alert('No backup file found in Documents.');
  }
}
