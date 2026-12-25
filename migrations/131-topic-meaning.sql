-- The agent sorts questions by the name of a topic too, and customers read who answers it. So any change to what was
-- tested and approved takes both back.
drop trigger reopen_topic on agent_topics;
create trigger reopen_topic before update of name_en,name_ar,about,route,team_id,link,helper_en,helper_ar on agent_topics
  for each row
  when ((new.name_en,new.name_ar,new.about,new.route,new.team_id,new.link,new.helper_en,new.helper_ar) is distinct from
    (old.name_en,old.name_ar,old.about,old.route,old.team_id,old.link,old.helper_en,old.helper_ar))
  execute function reopen_topic();
