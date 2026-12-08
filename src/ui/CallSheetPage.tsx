import { Fragment, type CSSProperties } from 'react';
import type { CallContact, PitchDesign } from '../engine/types';
import { shortDate } from '../engine/calendar';
import { fmtTime, type Sheet } from '../engine/callsheet';
import { isEmbeddedImage } from './address';
import { isPlainColor } from './color';

/** The sheet itself, front and back, the way a feature prints it: the front carries the calls, where things are,
 *  the scenes with company moves, the cast, stunts, stand-ins and background, the special instructions by department
 *  and two days of advance; the back is every crew call by department with the hospital, the safety bulletins and
 *  the quote of the day. The same markup prints and previews; `design` dresses it in the pitch's brand. */
export function CallSheetPage({ s, print, design }: { s: Sheet; print?: boolean; design?: PitchDesign }) {
  const tbd = (v: string, what: string) => v.trim() || (print ? '' : <span className="muted">[add: {what}]</span>);
  const contacts = s.contacts.filter(c => !print || c.name.trim() || c.phone.trim());
  const by = (re: RegExp) => contacts.find(c => re.test(c.role));
  const upm = by(/upm|unit production|line producer/i),
    ad1 = by(/1st ad|first ad|1st assistant/i),
    ad2 = by(/2nd ad|second ad|2nd assistant/i);
  const who = (c?: CallContact) => (c ? `${c.name}${c.phone ? ` · ${c.phone}` : ''}` : '');
  // a placeholder crew list has the role for a name; the role is shown once
  const named = (x: { name: string; role: string }) =>
    x.name.trim() && x.name.trim().toLowerCase() !== x.role.trim().toLowerCase() ? x.name : '';
  const t = (v: string) => (v ? fmtTime(v) : '');
  // the brand's colours go into the sheet's stylesheet as variables, where one lands in `background:`: only a plain colour
  // gets through (a `url(…)` there would be fetched); anything else leaves the sheet's own colour in place
  const tone = (v: unknown) => (isPlainColor(v) ? v.trim() : undefined);
  const style = design
    ? ({
        '--cs-bg': tone(design.colors?.bg),
        '--cs-ink': tone(design.colors?.ink),
        '--cs-accent': tone(design.colors?.accent),
        '--cs-on-accent': tone(design.colors?.bg),
        '--cs-title': (typeof design.fonts?.title === 'string' && design.fonts.title) || 'inherit',
      } as CSSProperties)
    : undefined;
  const stunts = s.extras.filter(e => e.kind === 'stunt'),
    standins = s.extras.filter(e => e.kind === 'standin'),
    background = s.extras.filter(e => e.kind === 'background');
  // three columns balanced by head count: each department goes to the column that is shortest so far
  const deptCols: Sheet['depts'][] = [[], [], []];
  const height = [0, 0, 0];
  for (const d of s.depts) {
    const k = height.indexOf(Math.min(...height));
    deptCols[k].push(d);
    height[k] += d.people.length + 1.6;
  }
  const cls = `callsheet ${design ? 'brand' : ''}`;
  return (
    <>
      <div className={`${cls} front`} style={style}>
        <header className="cshead">
          <div className="who">
            {isEmbeddedImage(design?.logoDataUrl) && <img className="logo" src={design.logoDataUrl} alt="" />}
            <div className="co">{tbd(s.company, 'production company')}</div>
            <div className="title">{s.title}</div>
            <div className="small">{s.version}</div>
            {contacts
              .filter(c => /producer|director/i.test(c.role) && !/assistant|\bad\b/i.test(c.role))
              .map((c, i) => (
                <div key={i} className="small">
                  <b>{c.role}:</b> {c.name}
                  {c.phone ? ` · ${c.phone}` : ''}
                </div>
              ))}
          </div>
          <div className="callbox">
            <div className="lbl">General crew call</div>
            <div className="big">{fmtTime(s.crewCall)}</div>
            <div className="small">See back for individual call times</div>
            <div className="trio">
              <span>
                <b>Rehearsal</b>
                <br />
                {t(s.rehearsal || s.crewCall)}
              </span>
              <span>
                <b>Shooting call</b>
                <br />
                {fmtTime(s.shootingCall)}
              </span>
              <span>
                <b>Lunch</b>
                <br />
                {fmtTime(s.lunch)}
              </span>
            </div>
          </div>
          <div className="when">
            <div className="date">{s.dateText}</div>
            <div className="dayof">
              Day {s.dayIndex} of {s.dayCount}
            </div>
            <div className="small">
              {s.weather ? (
                <>
                  Weather: {s.weather}
                  <br />
                </>
              ) : null}
              {s.sunrise ? (
                <>
                  Sunrise {s.sunrise} · Sunset {s.sunset}
                </>
              ) : print ? null : (
                <span className="muted">[add coordinates to the location for sunrise and sunset]</span>
              )}
            </div>
            <div className="small">Est. wrap {fmtTime(s.wrap)}</div>
          </div>
        </header>
        <div className="banner">{s.banner}</div>
        <div className="strip">
          {(
            [
              ['Crew parking', s.logistics.parking],
              ['Basecamp', s.logistics.basecamp || s.logistics.parking],
              ['Bathrooms', s.logistics.bathrooms || 'at basecamp'],
              ['Lunch', s.logistics.lunchAt || 'at basecamp'],
              ['Working trucks', s.logistics.trucks || s.logistics.parking],
              ['Hospital', s.logistics.hospital],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k}>
              <h4>{k}</h4>
              <div>{tbd(v, k.toLowerCase())}</div>
            </div>
          ))}
        </div>
        <table className="sched">
          <colgroup>
            <col style={{ width: '6%' }} />
            <col style={{ width: '45%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '20%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Scene</th>
              <th className="l">Set / description</th>
              <th className="l">Cast</th>
              <th>D/N</th>
              <th>Pages</th>
              <th className="l">Location</th>
            </tr>
          </thead>
          <tbody>
            {s.scenes.map((x, i) => (
              <Fragment key={i}>
                {i > 0 &&
                  x.location?.id !== s.scenes[i - 1].location?.id &&
                  (x.location || s.scenes[i - 1].location) && (
                    <tr className="move">
                      <td colSpan={6}>Company move</td>
                    </tr>
                  )}
                <tr>
                  <td>{x.number}</td>
                  <td className="l">
                    <b>
                      {x.ie}. {x.set}
                    </b>
                    {x.synopsis && <span className="syn"> {x.synopsis}</span>}
                  </td>
                  <td className="l">{x.castIds.join(', ')}</td>
                  <td>{x.tod}</td>
                  <td>{x.pages}</td>
                  <td className="l">
                    {x.location ? (
                      <>
                        <b>{x.location.name}</b>
                        {x.location.address && (i === 0 || x.location.id !== s.scenes[i - 1].location?.id) && (
                          <div className="small">{x.location.address}</div>
                        )}
                      </>
                    ) : (
                      ''
                    )}
                  </td>
                </tr>
              </Fragment>
            ))}
            <tr className="sub">
              <td colSpan={4} className="l">
                Total
              </td>
              <td>{s.pages}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <table className="cast">
          <thead>
            <tr>
              <th>#</th>
              <th className="l">Cast</th>
              <th className="l">Role</th>
              <th>Status</th>
              {s.cast.some(c => c.pickup) && <th>Pickup</th>}
              <th>Report</th>
              <th>Hair / makeup</th>
              <th>Wardrobe</th>
              <th>Ready on set</th>
              <th className="l">Notes</th>
            </tr>
          </thead>
          <tbody>
            {s.cast.map(c => (
              <tr key={c.castId}>
                <td>{c.castId}</td>
                <td className="l">{c.actor}</td>
                <td className="l">{c.name}</td>
                <td>{c.status}</td>
                {s.cast.some(x => x.pickup) && <td>{t(c.pickup)}</td>}
                <td>{fmtTime(c.call)}</td>
                <td>{fmtTime(c.makeup)}</td>
                <td>{fmtTime(c.wardrobe)}</td>
                <td>{fmtTime(c.onSet)}</td>
                <td className="l">{c.note}</td>
              </tr>
            ))}
            {stunts.length > 0 && (
              <tr className="band">
                <td colSpan={10} className="l">
                  Stunts
                </td>
              </tr>
            )}
            {stunts.map((e, i) => (
              <tr key={e.id}>
                <td>{`${i + 1}X`}</td>
                <td className="l">{e.name}</td>
                <td className="l">{e.role}</td>
                <td>SW</td>
                {s.cast.some(x => x.pickup) && <td />}
                <td>{t(e.call || s.crewCall)}</td>
                <td />
                <td />
                <td>{t(e.onSet || s.shootingCall)}</td>
                <td className="l">{e.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="twocol">
          <div>
            <table className="extras">
              <thead>
                <tr>
                  <th className="l">Stand-ins / photo doubles</th>
                  <th>In</th>
                  <th className="l">Notes</th>
                </tr>
              </thead>
              <tbody>
                {standins.map(e => (
                  <tr key={e.id}>
                    <td className="l">
                      {e.name}
                      {e.role ? ` (${e.role})` : ''}
                    </td>
                    <td>{t(e.call || s.crewCall)}</td>
                    <td className="l">{e.note}</td>
                  </tr>
                ))}
                {standins.length === 0 && (
                  <tr>
                    <td colSpan={3} className="l muted">
                      none
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <table className="extras">
              <thead>
                <tr>
                  <th className="l">Background</th>
                  <th>In</th>
                  <th>Ready on set</th>
                  <th className="l">Notes</th>
                </tr>
              </thead>
              <tbody>
                {background.map(e => (
                  <tr key={e.id}>
                    <td className="l">
                      {e.name}
                      {e.role ? ` · ${e.role}` : ''}
                    </td>
                    <td>{t(e.call)}</td>
                    <td>{t(e.onSet)}</td>
                    <td className="l">{e.note}</td>
                  </tr>
                ))}
                {background.length === 0 && (
                  <tr>
                    <td colSpan={4} className="l muted">
                      none
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div>
            <table className="instr">
              <thead>
                <tr>
                  <th colSpan={2} className="l">
                    Special instructions
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.instructions.map(x => (
                  <tr key={x.dept}>
                    <td className="l dept">{x.dept}</td>
                    <td className="l">{x.items.join(' · ')}</td>
                  </tr>
                ))}
                {s.instructions.length === 0 && (
                  <tr>
                    <td colSpan={2} className="l muted">
                      {print ? '' : "tags on the day's scenes and lines typed for the day land here"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {s.safety && (
              <p className="small">
                <b>Safety:</b> {s.safety}
              </p>
            )}
            {s.meals && (
              <p className="small">
                <b>Meals:</b> {s.meals}
              </p>
            )}
          </div>
        </div>
        {s.advance.length > 0 && (
          <table className="advance">
            <thead>
              <tr>
                <th colSpan={6} className="l band">
                  Advance schedule
                </th>
              </tr>
            </thead>
            <tbody>
              {s.advance.map(a => (
                <Fragment key={a.dayIndex}>
                  <tr className="dayrow">
                    <td colSpan={6} className="l">
                      <b>Shoot day {a.dayIndex}</b>
                      {a.date ? ` · ${shortDate(a.date)}` : ''} · estimated crew call {fmtTime(a.crewCall)}
                    </td>
                  </tr>
                  {a.scenes.slice(0, 5).map((x, i) => (
                    <tr key={i}>
                      <td>{x.number}</td>
                      <td className="l">
                        {x.ie}. {x.set}
                      </td>
                      <td className="l">{x.castIds.join(', ')}</td>
                      <td>{x.tod}</td>
                      <td>{x.pages}</td>
                      <td className="l">{x.location?.name ?? ''}</td>
                    </tr>
                  ))}
                  {a.scenes.length > 5 && (
                    <tr>
                      <td colSpan={6} className="l muted">
                        and {a.scenes.length - 5} more
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        <footer className="csfoot">
          <span>
            <b>UPM:</b> {who(upm)}
          </span>
          <span>
            <b>1st AD:</b> {who(ad1)}
          </span>
          <span>
            <b>2nd AD:</b> {who(ad2)}
          </span>
        </footer>
      </div>
      <div className={`${cls} back`} style={style}>
        <header className="backhead">
          <span className="big">{fmtTime(s.crewCall)}</span>
          <span className="ttl">Crew call</span>
          <span>
            {s.title} · Day {s.dayIndex} of {s.dayCount} · {s.date ? shortDate(s.date) : ''}
          </span>
        </header>
        <div className="crewcols">
          {deptCols.map((col, k) => (
            <div key={k}>
              {col.map(d => (
                <table key={d.dept} className="crew">
                  <thead>
                    <tr>
                      <th colSpan={3} className="l">
                        {d.dept}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.people.map(x => {
                      const n = named(x);
                      return (
                        <tr key={x.id}>
                          <td className="l role" colSpan={n ? 1 : 2}>
                            {x.role}
                          </td>
                          {n && <td className="l">{n}</td>}
                          <td className="call">{/^o\/?c$/i.test(x.call) ? 'O/C' : fmtTime(x.call)}</td>
                        </tr>
                      );
                    })}
                    {d.people.length === 0 && (
                      <tr>
                        <td className="l" colSpan={2}>
                          {d.dept}
                        </td>
                        <td className="call">{fmtTime(d.call)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ))}
            </div>
          ))}
        </div>
        <div className="backrow">
          <div>
            <h4>Safety bulletins for today's work</h4>
            <p>{tbd(s.bulletins, 'bulletin numbers')}</p>
          </div>
          <div>
            <h4>Nearest hospital</h4>
            <p>{tbd(s.logistics.hospital, 'hospital')}</p>
          </div>
          <div>
            <h4>Quote of the day</h4>
            <p className="quote">{s.quote ? `“${s.quote}”` : ''}</p>
          </div>
        </div>
        <div className="backrow">
          <div>
            <h4>Total lunches</h4>
            <p>{s.lunches}</p>
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <h4>Additional notes</h4>
            <p>{tbd(s.notes, 'notes for the day')}</p>
          </div>
        </div>
        <p className="small muted">All safety bulletins are available from the AD department on request.</p>
      </div>
    </>
  );
}
