import { createRoot } from 'react-dom/client';
import Page from './routes/page';
import './routes/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('缺少页面挂载节点');
createRoot(root).render(<Page />);
