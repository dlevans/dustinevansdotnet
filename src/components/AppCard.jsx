import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { Reveal } from './Reveal'
import Link from './Link'
import { iconFor } from '../icons'

export default function AppCard({ app, index }) {
  const { title, description, tags, image, imageAlt, playStore, comingSoon, project } = app
  const media = (
    <>
      {comingSoon && <span className="card__badge">Coming soon</span>}
      {image ? (
        <img src={image} alt={imageAlt || `${title} screenshot`} loading="lazy" />
      ) : (
        <span className="card__placeholder">
          <FontAwesomeIcon icon={iconFor('android')} />
        </span>
      )}
    </>
  )
  return (
    <Reveal as="article" className="card-wrap" delay={(index % 3) * 100}>
      <div className="card">
        {comingSoon ? (
          <div className="card__media" data-variant={index % 3}>{media}</div>
        ) : (
          <a
            className="card__media"
            data-variant={index % 3}
            href={playStore}
            target="_blank"
            rel="noreferrer"
            aria-label={`${title} on Google Play`}
          >
            {media}
          </a>
        )}
        <div className="card__body">
          <h3>
            {comingSoon ? title : <a href={playStore} target="_blank" rel="noreferrer">{title}</a>}
          </h3>
          <p>{description}</p>
          <ul className="tags">
            {tags.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {project && (
            <div className="card__links">
              <Link to={`/projects/${project}`}>Read more →</Link>
            </div>
          )}
          {!comingSoon && (
            <a className="card__store" href={playStore} target="_blank" rel="noreferrer">
              <img src="/badges/google-play.png" alt={`Get ${title} on Google Play`} width="155" height="60" />
            </a>
          )}
        </div>
      </div>
    </Reveal>
  )
}
