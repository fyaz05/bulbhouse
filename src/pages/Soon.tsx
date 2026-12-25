import { Link } from '@tanstack/react-router';
import { useHome } from '~/lib/home';
import { House } from '~/ui/House';

/** Stands in for a page that isn't built yet, or doesn't exist. */
export function Soon({ title, text }: { title: string; text: string }) {
  const { devices = [] } = useHome();
  return (
    <>
      <div className="mx-auto grid w-full max-w-[1360px] flex-1 px-5 wide:grid-cols-2 wide:gap-22 wide:px-12">
        <div className="pt-9"><h1 className="text-[34px] leading-[1.02] tracking-[-0.035em] wide:text-[56px]">{title}</h1><p className="mt-3.5 max-w-[30em] text-muted">{text}</p><Link to="/" className="fill solid mt-7">Go to the lights</Link></div>
        <div className="mx-auto w-full max-w-[560px] self-end max-wide:max-w-[300px]"><House devices={devices} picture={devices.length ? undefined : 'dark'} /></div>
      </div>
      <div aria-hidden="true" className="h-14 bg-earth" />
    </>
  );
}
