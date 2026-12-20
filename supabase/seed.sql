insert into rentalops.homes values
(1,'Acacia Residences','Bajada',18500,1,42,true,true,true,12,'Furnished with a balcony. One cat or small dog up to 10 kg.'),
(2,'The Grove Loft','Lanang',19500,1,48,true,true,true,6,'Furnished corner loft with a desk. Up to two cats or small dogs.'),
(3,'Palma Studio','Matina',15500,0,32,true,true,true,6,'Furnished with a private terrace. One cat or dog up to 15 kg.'),
(4,'Coral Court','Ecoland',12000,0,26,true,false,true,6,'Furnished. One cat or small dog.'),
(5,'Luna Townhouse','Matina',28000,3,102,true,true,true,12,'Furnished with a garden. Two pets welcome.'),
(6,'Fern Studios','Lanang',13500,0,26,false,true,true,6,'Furnished with a study nook.'),
(7,'Brickhouse Lofts','Bajada',21000,1,46,false,true,true,12,'Furnished with a work area.'),
(8,'Skyline Terrace','Buhangin',26500,2,78,true,true,true,12,'Furnished with a balcony. One dog or cat welcome.'),
(9,'Indigo House','Ecoland',14500,1,34,false,false,true,6,'Furnished with a lounge.'),
(10,'Narra Suites','Buhangin',18000,1,40,true,true,false,12,'Furnished. One pet welcome.'),
(11,'Canopy Heights','Lanang',38000,3,125,true,true,true,12,'Furnished with a terrace. Two pets welcome.'),
(12,'Pearl Place','Matina',11000,0,24,false,false,true,6,'Furnished with a breakfast bar.')
on conflict (id) do nothing;
insert into rentalops.viewings
select id,d, case when (id+d)%2=0 then time '10:00' else time '14:30' end
from rentalops.homes cross join generate_series(1,6) d where (d+id)%3<>0
on conflict do nothing;
