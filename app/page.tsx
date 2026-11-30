import SiteShell from '@/components/interface/SiteShell';
import {
  ArchiveList,
  AwardsList,
  BadmintonPanel,
  ChessPanel,
  ContactLinks,
  HeroActions,
  PianoPanel,
  RepertoirePanel,
  WorkList,
} from '@/components/interface/Panels';
import { person, badminton } from '@/lib/content';

const Passage = ({ h }: { h: string }) => <div className="passage" style={{ ['--h' as string]: h }} aria-hidden="true" />;

export default function Home() {
  return (
    <>
      <SiteShell />
      <main id="content">
        <section id="home" data-section="home" aria-label="Introduction">
          <div className="stop hero" data-station id="home-stop">
            <div className="panel">
              <h1>{person.name}</h1>
              <p className="lede">
                {person.heroLine} {person.heroSub}
              </p>
              <HeroActions />
            </div>
          </div>
        </section>

        <Passage h="240vh" />

        <section id="about" data-section="about" data-zone="intro" aria-labelledby="about-h">
          <div className="stop" data-station id="about-stop">
            <div className="panel">
              <h2 id="about-h">About</h2>
              <p className="lede">{person.about}</p>
              <p className="muted">{person.aboutMore}</p>
              <nav className="sr-only" aria-label="Jump to a hobby">
                <a href="#cubing">Speedcubing</a> <a href="#chess">Chess</a> <a href="#piano">Piano</a> <a href="#badminton">Badminton</a>{' '}
                <a href="#work-lab">Technical work</a>
              </nav>
            </div>
          </div>
        </section>

        <Passage h="150vh" />

        <section id="work" data-section="work" data-zone="biomedical" aria-labelledby="work-h">
          <div className="stop" data-station id="work-lab">
            <div className="panel">
              <h2 id="work-h">Technical work</h2>
              <WorkList />
            </div>
          </div>
        </section>

        <Passage h="140vh" />

        <section id="playground" data-section="playground" data-zone="playground" aria-labelledby="playground-h">
          <div className="stop" data-station id="chess">
            <div className="panel">
              <h2 id="playground-h">Play Andrew</h2>
              <ChessPanel />
            </div>
          </div>
          <Passage h="80vh" />
          <div className="stop" data-station id="piano">
            <div className="panel">
              <h2>Piano</h2>
              <PianoPanel />
              <RepertoirePanel />
            </div>
          </div>
          <Passage h="80vh" />
          <div className="stop" data-station id="badminton">
            <div className="panel">
              <h2>Play Andrew</h2>
              <BadmintonPanel />
              <p className="note">
                I won CWOSSA in 2023.{' '}
                <a className="text-link" href={badminton.article} target="_blank" rel="noopener noreferrer">
                  Read the article ↗
                </a>
              </p>
            </div>
          </div>
        </section>

        <Passage h="130vh" />

        <section id="awards" data-section="awards" data-zone="archive" aria-labelledby="awards-h">
          <div className="stop" data-station id="awards-hall">
            <div className="panel">
              <h2 id="awards-h">Awards</h2>
              <AwardsList />
            </div>
          </div>
        </section>

        <Passage h="80vh" />

        <section id="experience" data-section="experience" data-zone="archive" aria-labelledby="experience-h">
          <div className="stop" data-station id="experience-archive">
            <div className="panel">
              <h2 id="experience-h">Experience</h2>
              <ArchiveList />
            </div>
          </div>
        </section>

        <Passage h="120vh" />

        <section id="contact" data-section="contact" data-zone="contact" aria-labelledby="contact-h">
          <div className="stop" data-station id="contact-stop">
            <div className="panel">
              <h2 id="contact-h">{person.name}</h2>
              <p className="lede">{person.contactLine}</p>
              <ContactLinks />
            </div>
          </div>
        </section>
      </main>
      <footer className="site-foot">
        <span>
          {person.name}, {person.program}, {person.school}
        </span>
      </footer>
    </>
  );
}
