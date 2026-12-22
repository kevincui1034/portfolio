import About from "@/components/site/About";
import Contact from "@/components/site/Contact";
import Film from "@/components/site/Film";
import Header from "@/components/site/Header";
import Work from "@/components/site/Work";

export default function HomePage() {
  return (
    <>
      <a className="skip" href="#work">
        Skip the film, go to the work
      </a>
      <Header />
      <main>
        <Film />
        <Work />
        <About />
        <Contact />
      </main>
    </>
  );
}
