import { Navigate, useParams } from 'react-router-dom';
import DeepLinkHandler from '../../components/DeepLinkHandler';
import { useAuth } from '../../context/AuthContext';

/** starstreak.org/join/<code>: signed in on the web, open the invite in the web app. */
const CommunityInviteLink = () => {
  const { code } = useParams();
  const { user, authLoading } = useAuth();
  const safe = /^[A-Za-z0-9_-]{4,64}$/.test(code || '') ? code : null;
  if (!authLoading && user && safe) return <Navigate to={`/join-community/${safe}`} replace />;
  return <DeepLinkHandler type="communityInvite" webPath={safe ? `/join-community/${safe}` : null} />;
};

export default CommunityInviteLink;
