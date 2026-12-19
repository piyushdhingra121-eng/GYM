import type { ReactNode } from "react";

/** A file name, a button or a menu name inside a step. */
function Name({ children }: { children: ReactNode }) {
  return <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{children}</code>;
}

/** One block of steps that folds open and shut. Plain HTML, so it needs no script. */
function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="rounded-xl border border-border">
      <summary className="cursor-pointer select-none px-3.5 py-2.5 text-sm font-medium">{title}</summary>
      <div className="space-y-3 border-t border-border px-3.5 py-3 text-sm">{children}</div>
    </details>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-2 break-words pl-5">{children}</ol>;
}

/**
 * The steps for the fingerprint machine, in plain words. They are the same as READ-ME-FIRST.txt in the machine-bridge folder,
 * so keep the two in step. Shown on the Check-ins page (open, until a machine is connected) and in Settings (folded).
 */
export function MachineSteps({ setupOpen = false }: { setupOpen?: boolean }) {
  return (
    <div className="space-y-2.5">
      <Fold title="Steps to connect the machine (first time only)" open={setupOpen}>
        <p className="text-muted">
          Do these on the computer at your gym that stays switched on. The <Name>machine-bridge</Name> folder is in your project folder. The same
          steps are written in <Name>READ-ME-FIRST.txt</Name> inside it.
        </p>
        <Steps>
          <li>
            Copy the <Name>machine-bridge</Name> folder to the gym computer (for example into Documents).
          </li>
          <li>
            Double-click <Name>1-install.bat</Name> and wait until it says “Done”. It needs the internet.
          </li>
          <li>
            At the machine press <Name>M/OK</Name>, open <Name>COMM.</Name>, then <Name>Ethernet</Name>. Write down the IP address (like 192.168.1.50) and
            the Port (usually 4370). Then open <Name>PC Connection</Name> (some machines call it Comm Key) and write down the number. 0 means no key.
          </li>
          <li>
            Double-click <Name>2-setup.bat</Name> and answer its questions: the machine’s IP address (or press Enter and it searches for the machine), the
            port, the Comm Key, then your database address (it starts with libsql://) and a database key. Make a new key in Turso just for this computer,
            so you can cancel it any time. It tests both before it saves anything.
          </li>
          <li>
            Double-click <Name>3-test.bat</Name>. It only reads the machine and changes nothing. It shows the machine’s model and how many people on it
            match your members.
          </li>
          <li>
            Double-click <Name>4-run.bat</Name> and leave its window open (you can minimise it). New check-ins show on the Check-ins page about half a
            minute after someone checks in.
          </li>
          <li>
            To make it start by itself, press the Windows key + R, type <Name>shell:startup</Name> and press Enter. Move a shortcut to{" "}
            <Name>4-run.bat</Name> into the folder that opens. Also set the computer to never sleep while the gym is open.
          </li>
        </Steps>
        <p className="text-muted">
          <strong className="font-semibold">Matching people:</strong> a person’s User ID on the machine must be the number at the end of their member ID.
          AE-0007 is ID 7 and AE-0142 is ID 142. <Name>3-test.bat</Name> lists the people who do not match.
        </p>
        <p className="text-muted">
          <strong className="font-semibold">Old gym program (Lyfo / GymNexa):</strong> close it while <Name>4-run.bat</Name> runs. Each time it connects
          it clears the check-ins saved on the machine, so any that were not copied yet would be lost.
        </p>
      </Fold>

      <Fold title="Steps to stop members whose plan has expired (optional)">
        <p className="text-muted">
          Do this only after the steps above work and check-ins are coming in. The machine then refuses a member whose plan has ended, and accepts them
          again as soon as they renew. Nobody is deleted and no fingerprint is touched.
        </p>
        <Steps>
          <li>
            Close the <Name>4-run</Name> window.
          </li>
          <li>
            Stand at the machine with one person (you can be the one). Double-click <Name>5-try-one-person.bat</Name> and type that person’s machine ID
            (a normal member, not an administrator). It switches them off. They put a finger on the machine and it must refuse them. Then it switches
            them on and the machine must accept them.
          </li>
          <li>
            <Name>RESULT: passed</Name> means your machine really obeys the switch. If it let the person in while they were switched off, stop here (skip
            the step about the switch) and tell the person who set up your website which machine model you have.
          </li>
          <li>
            Double-click <Name>4-run.bat</Name> again and leave it open.
          </li>
          <li>
            On the website open <Name>Settings</Name>, then <Name>Fingerprint machine</Name>. Tick <Name>Stop members whose plan has expired</Name> and
            press <Name>Save</Name>. Within a minute the expired members are switched off.
          </li>
          <li>
            To let one person in anyway, open their member page, find <Name>Fingerprint entry</Name>, choose for how long and press{" "}
            <Name>Let them in</Name>. <Name>Stop letting them in</Name> ends it at once.
          </li>
        </Steps>
        <p className="text-muted">
          <strong className="font-semibold">Something wrong?</strong> Double-click <Name>6-let-everyone-in.bat</Name>: it switches everybody on again and
          turns the website’s switch off. Or untick the switch in Settings and press Save.
        </p>
        <p className="text-muted">
          It only works while <Name>4-run.bat</Name> is open on the gym computer.
        </p>
      </Fold>
    </div>
  );
}
