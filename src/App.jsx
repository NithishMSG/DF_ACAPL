// The whole page, put together from the pieces in the components folder.
import Header from './components/Header.jsx';
import Filters from './components/Filters.jsx';
import ProjectsMain from './components/ProjectsMain.jsx';
import EntryTab from './components/EntryTab.jsx';
import CustomTab from './components/CustomTab.jsx';

export default function App() {
  return (
    <>
      <Header />
      <div className="page">
        <Filters />
        <ProjectsMain />
      </div>
      <EntryTab />
      <CustomTab />
    </>
  );
}
