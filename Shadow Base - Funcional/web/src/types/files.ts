/** File/directory item returned by the file listing API. */
export interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
}
