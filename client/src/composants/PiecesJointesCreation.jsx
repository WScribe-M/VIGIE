import { FileDrop } from './FileDrop.jsx';

export function PiecesJointesCreation({ fichiers, onChange }) {
  return <FileDrop fichiers={fichiers} onChange={onChange} />;
}
