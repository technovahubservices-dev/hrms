import logo from "../assets/technovahub.png";

export default function PoweredBy() {
  return (
    <footer className="flex shrink-0 justify-end px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 lg:px-8 print:hidden">
      <a
        href="https://technovahub.in/"
        target="_blank"
        rel="noopener noreferrer"
        className="group inline-flex items-center gap-2.5 rounded-md text-xs font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-4 dark:text-slate-400 dark:focus-visible:ring-offset-slate-900"
      >
        <img src={logo} alt="" width={1001} height={953} className="h-auto w-11 shrink-0 sm:w-12" />
        <span>
          Powered by{" "}
          <span className="font-semibold text-slate-800 underline-offset-4 group-hover:underline dark:text-slate-100">
            TechnovaHub
          </span>
        </span>
      </a>
    </footer>
  );
}
