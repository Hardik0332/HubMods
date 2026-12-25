import { Details } from '@/components/Details';
import { Film } from '@/components/Film';
import { Nav } from '@/components/Nav';

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <Film />
        <Details />
      </main>
    </>
  );
}
