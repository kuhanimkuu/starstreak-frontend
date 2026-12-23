import { Navigate, useParams } from 'react-router-dom';
import DeepLinkHandler from '../../components/DeepLinkHandler';
import { useAuth } from '../../context/AuthContext';

/** starstreak.org/invite/<code> (a group chat invite): signed in on the web, open it in the web app. */
const InviteLink = () => {
  const { code } = useParams();
  const { user, authLoading } = useAuth();
  const safe = /^[A-Za-z0-9_-]{4,64}$/.test(code || '') ? code : null;
  if (!authLoading && user && safe) return <Navigate to={`/join-group/${safe}`} replace />;
  return <DeepLinkHandler type="invite" webPath={safe ? `/join-group/${safe}` : null} />;
};

export default InviteLink;
