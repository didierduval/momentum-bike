// The food tracker's built-in list (4.0, docs/health/food.md): 336 everyday foods in English, French and German with
// energy and nutrients per 100 g (drinks: per 100 ml). Made by tools/make-food-list.mjs, not by hand, from
// CIQUAL 2025 (ANSES, CC BY 4.0, ids c…) and BLS 4.0 (Max Rubner-Institut, CC BY 4.0, ids b…); ids r… are worked out from
// ingredients of these tables. Loaded only when a food is looked up (dynamic import); js/core/food-search.js reads it.
// A line: id; usual amount ('150p' a piece, '150' a portion in g, '250m' one in ml); en; fr; de; other words;
// kcal; protein; carbs; fat; fibre; sugar; salt (g; empty: not known).

export const FOOD_LIST = `
c13039;180p;Apple;Pomme;Apfel;maçã;54;0.3;11.6;0.3;1.4;10.6;0
c13005;120p;Banana;Banane;Banane;;88;1.1;19.7;0;2.7;15.6;0
c13034;150p;Orange;Orange;Orange;laranja apfelsine;42;0.8;8;0;2.7;7.6;0
c13024;70p;Clementine, mandarin;Clémentine, mandarine;Clementine, Mandarine;tangerina;46;0.8;9.2;0;1.7;8.6;0
c13009;90p;Lemon;Citron;Zitrone;limão;24;0.3;1.6;0;0;0.8;0
c13040;250p;Grapefruit;Pamplemousse;Grapefruit;toranja;34;0.8;5.9;0;1.1;5.9;0
c13037;170p;Pear;Poire;Birne;pera;57;0.4;12.3;0.3;2.9;9.8;0
c13043;140p;Peach;Pêche;Pfirsich;pêssego;38;0.9;7.5;0.3;1.5;6.8;0
c13399;130p;Nectarine;Nectarine;Nektarine;brugnon;50;0.7;11.3;0;0.5;8.8;0
c13000;45p;Apricot;Abricot;Aprikose;marille damasco;44;0.8;9;0;1.7;6.7;0
c13100;50p;Plum;Prune;Pflaume;zwetschge ameixa;52;0.7;9.9;0.3;1.4;9.9;0
c13008;125;Cherries;Cerises;Kirschen;cereja;54;0.8;13;0;1.6;10;0
c13395;125;Grapes;Raisin;Weintrauben;trauben uvas;71;0.7;16.3;0.3;1.1;15.4;0
c13014;150;Strawberries;Fraises;Erdbeeren;morango;35;0.6;6;0;3.8;5.6;0
c13015;125;Raspberries;Framboises;Himbeeren;framboesa;48;1.2;5.8;0.8;4.3;5.4;0
c13028;125;Blueberries;Myrtilles;Heidelbeeren;blaubeeren mirtilo;58;0.9;10.6;0.3;2.4;10;0
c13029;125;Blackberries;Mûres;Brombeeren;amora;46;1.1;6.5;0.7;5.2;6.1;0
c13021;75p;Kiwi;Kiwi;Kiwi;;61;0.9;11;0.6;2.4;8.9;0
c13002;120;Pineapple;Ananas;Ananas;abacaxi;52;0.3;11.7;0;1.2;10.5;0
c13025;200p;Mango;Mangue;Mango;manga;71;0.6;14.3;0;1.6;12.9;0
c13036;250;Watermelon;Pastèque;Wassermelone;melancia;35;0.7;8.3;0;0.5;7.9;0
c13026;200;Melon (cantaloupe);Melon (charentais);Melone (Cantaloupe);melão;60;1.1;14.8;0;1.3;10.6;0.06
c13018;150;Pomegranate;Grenade;Granatapfel;romã;81;1.4;14.3;1.2;2.3;13.3;0
c13012;50p;Fig;Figue;Feige;figo;68;1.2;13.5;0;4.1;12.2;0.01
c13066;170p;Persimmon;Kaki;Kaki;dióspiro sharon;66;0.9;14.3;0;3.4;13.9;0
c13035;150;Papaya;Papaye;Papaya;;40;0.8;8.5;0;1.8;8.1;0
c13134;150;Fruit salad;Salade de fruits;Obstsalat;;79;0.6;18;0.2;1.4;14.2;0
c13038;100;Apple compote;Compote de pommes;Apfelmus;applesauce;107;0.3;25.8;0.2;1.5;22.6;0.03
c13011;8p;Date, dried;Datte séchée;Dattel, getrocknet;tâmara;287;1.8;64.7;0.3;7.3;64.7;0.1
c13042;8p;Prune;Pruneau;Trockenpflaume;dried plum ameixa seca;229;1.6;55.4;0.4;5.1;38.1;0
c13046;30;Raisins;Raisins secs;Rosinen;sultanas passas;322;3;73.2;0.9;4.2;70.3;0.01
c13001;8p;Dried apricot;Abricot sec;Aprikose, getrocknet;;239;2.9;59.1;0.5;8.3;34.3;0
c20385;120p;Tomato;Tomate;Tomate;;19;0.6;3.7;0;1;3.2;0
c20172;15p;Cherry tomato;Tomate cerise;Kirschtomate;;32;1.3;5.6;0;1.2;4.8;0
c20019;100;Cucumber;Concombre;Gurke;pepino;17;0.7;2.9;0.1;0.5;1.7;0.01
c20009;80p;Carrot, raw;Carotte crue;Karotte, roh;möhre cenoura;30;0.8;5.2;0;2.9;4.8;0.12
c20353;150;Carrots, cooked;Carottes cuites;Karotten, gekocht;möhren;33;0.4;6.2;0.2;3.4;5.7;0.11
c25604;60;Green salad, no dressing;Salade verte, sans sauce;Grüner Salat, ohne Dressing;lettuce laitue kopfsalat alface;14;1;1.5;0.1;1.3;0.8;0.05
c20041;150p;Sweet pepper, raw;Poivron cru;Paprika, roh;pimento;23;0.8;3.5;0.3;1.5;1.5;0.02
c20034;90p;Onion, raw;Oignon cru;Zwiebel, roh;cebola;39;1.1;6.3;0.6;1.7;4.8;0.1
c20351;150;Broccoli, cooked;Brocoli cuit;Brokkoli, gekocht;brócolos;30;3.2;1.8;0.6;2.6;1.1;0.04
c20017;150;Cauliflower, cooked;Chou-fleur cuit;Blumenkohl, gekocht;couve-flor karfiol;21;1.6;1.6;0.5;2;0;0
c20021;150;Courgette, cooked;Courgette cuite;Zucchini, gekocht;curgete;16;0.9;1.4;0.4;1.5;0;0.1
c20002;150;Aubergine, cooked;Aubergine cuite;Aubergine, gekocht;eggplant beringela;27;0.8;4.2;0.2;2.5;3.2;0
c20030;150;Green beans, cooked;Haricots verts cuits;Grüne Bohnen, gekocht;feijão verde;29;2;3;0.2;4;0;0.4
c20326;120;Peas, cooked;Petits pois cuits;Erbsen, gekocht;ervilhas;81;6.4;9.9;0.6;4.8;1.6;0.02
c20336;150;Spinach, cooked;Épinards cuits;Spinat, gekocht;espinafres;27;3.4;0;0.7;3.5;0;0.03
c20327;150;Leek, cooked;Poireau cuit;Lauch, gekocht;porree alho francês;25;2.6;2.2;0;3.4;1.8;0
c20066;80;Sweetcorn, canned;Maïs doux en boîte;Mais, Dose;milho;105;2.7;18.3;1.7;3.1;2.4;0.59
c20003;100;Beetroot, cooked;Betterave cuite;Rote Bete, gekocht;beterraba;42;1.4;7.1;0.4;2.5;6.7;0.23
c20056;80;Mushrooms, raw;Champignons crus;Champignons, roh;cogumelos;21;2.1;1.8;0.4;1;1.6;0.1
c20096;150;Pumpkin, cooked;Potiron cuit;Kürbis, gekocht;courge abóbora;26;0.8;4.5;0.1;2;3.1;0
c20045;10p;Radish;Radis;Radieschen;rabanete;11;0.9;1.5;0;1.4;1.1;0.04
c20023;60;Celery;Céleri branche;Staudensellerie;aipo;15;0.6;2.4;0;2.2;1.3;0.2
c20028;100;Fennel, raw;Fenouil cru;Fenchel, roh;funcho;18;1;2.6;0;2.6;2.2;0.06
c20349;150;Asparagus, cooked;Asperges cuites;Spargel, gekocht;espargos;21;2;1.7;0.3;1.7;1.2;0.01
c20309;150;Brussels sprouts, cooked;Choux de Bruxelles cuits;Rosenkohl, gekocht;;44;3.2;5.4;0;4.8;4.1;0.02
c20308;150;White cabbage, cooked;Chou blanc cuit;Weißkohl, gekocht;repolho;21;1;3.2;0;2.7;2.8;0.02
b40398;150;Red cabbage with apple;Chou rouge aux pommes;Rotkohl mit Apfel;blaukraut;62;1;4.9;3.7;1.9;4.6;0.19
b42638;150;Kale, cooked;Chou kale cuit;Grünkohl, gekocht;couve galega;46;3.6;2.9;0.6;7.3;2.3;0.06
b40227;150;Sauerkraut;Choucroute (chou seul);Sauerkraut;;29;0.8;1.7;1.1;2.6;1.5;0.72
c13004;140p;Avocado;Avocat;Avocado;abacate;203;1.6;0;20.6;3.6;0.4;0.01
c13184;4p;Olive;Olive;Olive;azeitona;165;1.3;0.7;16.6;3.8;0;2.83
c25018;200;Ratatouille;Ratatouille;Ratatouille;;57;1.2;5;3.1;2;3.9;0.94
c4003;200;Potatoes, boiled;Pommes de terre à l’eau;Salzkartoffeln;batata cozida;81;1.8;16.8;0.3;1.8;0.9;0.05
c4026;200;Potatoes, baked;Pommes de terre au four;Ofenkartoffeln;batata assada;91;2.5;19;0.1;2.2;1.2;0.03
c4015;200;Potatoes, fried in a pan;Pommes de terre sautées;Bratkartoffeln;;137;2.5;17.3;5.7;2.6;2.2;0.51
c4032;150;Chips, French fries;Frites;Pommes frites;batatas fritas;258;3.3;32.7;11.9;3.9;0.6;0.07
c4040;200;Mashed potatoes;Purée de pommes de terre;Kartoffelpüree;puré stampf;117;2;11.3;6.7;1.8;1.3;0.6
b45496;120;Potato croquettes;Croquettes de pommes de terre;Kartoffelkroketten;;320;5.1;24.2;21.9;2.6;1.2;1.2
b39943;150;Potato pancakes;Galettes de pommes de terre;Kartoffelpuffer;reibekuchen rösti;206;4.2;18.1;12.6;1.5;1.1;0.52
c4102;180;Sweet potato, cooked;Patate douce cuite;Süßkartoffel, gekocht;batata doce;79;1.7;16.3;0.1;2.9;6.1;0.08
c9811;200;Pasta, cooked;Pâtes cuites;Nudeln, gekocht;spaghetti massa esparguete;167;6.7;31.4;1.1;2.2;0.9;0.05
c9870;80;Wholewheat pasta, dry;Pâtes complètes, crues;Vollkornnudeln, roh;;353;12.6;67.6;2.2;6.1;1.8;0.02
c9104;180;White rice, cooked;Riz blanc cuit;Reis, gekocht;arroz;155;3.3;33.2;0.7;1.4;0;0.04
c9125;180;Basmati rice, cooked;Riz basmati cuit;Basmatireis, gekocht;;148;3.2;32.9;0.4;0;0;0.04
c9103;180;Brown rice, cooked;Riz complet cuit;Vollkornreis, gekocht;arroz integral;187;4.1;37.6;1.8;2.1;0.1;0.04
c9683;180;Couscous, cooked;Couscous cuit;Couscous, gekocht;semoule cuscuz;164;6.4;31;0.9;2.8;3.4;0.04
c9691;180;Bulgur, cooked;Boulgour cuit;Bulgur, gekocht;;131;4.6;24.1;1;3.7;0;0.03
c9340;60;Quinoa, dry;Quinoa cru;Quinoa, roh;;358;14.1;58.1;6.1;7;;0.01
c25510;200;Gnocchi, cooked;Gnocchis cuits;Gnocchi, gekocht;;178;5;34.1;2;1.8;1.1;1.01
b45125;100p;Bread dumpling;Boulette de pain (Knödel);Semmelknödel;;156;7;22;4;1.5;2.4;0.89
c20360;200;Lentils, cooked;Lentilles cuites;Linsen, gekocht;lentilhas;125;10.1;16.2;0.6;8.4;0.2;0.01
c20507;150;Chickpeas, cooked;Pois chiches cuits;Kichererbsen, gekocht;grão de bico;148;8.3;17.7;3;8.2;0.3;0.03
c20503;150;Kidney beans, cooked;Haricots rouges cuits;Kidneybohnen, gekocht;feijão encarnado;116;9.6;12.3;0.6;11.6;0.5;0.02
c20502;150;White beans, cooked;Haricots blancs cuits;Weiße Bohnen, gekocht;feijão branco;112;6.8;12;1.1;13.8;0.3;0.02
c25621;50;Hummus;Houmous;Hummus;;258;8.1;9;19.9;5.2;1.7;1.08
c25571;20p;Falafel;Falafel;Falafel;;252;8.3;18.7;14.4;7.7;1.4;1.6
c20904;100;Tofu;Tofu;Tofu;;147;14.7;2.9;8.5;0;0.6;0.03
c20917;100;Tempeh;Tempeh;Tempeh;;157;17.6;7.9;4.7;6.2;0.2;0.1
c7001;60;Baguette;Baguette;Baguette;french bread pain cacete;287;9.1;58.3;1.4;2.7;2.3;1.25
c7000;40p;Bread (average), slice;Pain (valeur moyenne), tranche;Brot (Durchschnitt), Scheibe;pão toast;276;9;55;1.4;3.9;2.4;1.25
c7110;40p;Wholemeal bread, slice;Pain complet, tranche;Weizenvollkornbrot, Scheibe;pão integral;234;9.5;41.2;1.7;7.3;2.4;1.17
b38110;50p;Wholegrain rye bread, slice;Pain de seigle complet, tranche;Roggenvollkornbrot, Scheibe;;193;6;32.5;1.8;9.6;4.6;1.1
b38112;45p;Rye and wheat bread, slice;Pain de seigle et froment, tranche;Roggenmischbrot, Scheibe;graubrot;218;7.4;42;1;6.1;1.3;1.47
b40367;40p;Pumpernickel, slice;Pumpernickel, tranche;Pumpernickel, Scheibe;schwarzbrot;176;4.8;31.1;1.5;9.4;1.5;1.07
b38113;50p;White bread roll;Petit pain blanc;Brötchen;semmel weggli pãozinho;280;10.1;54;1.8;3.6;3.1;1.83
c7200;25p;Sandwich bread, slice;Pain de mie, tranche;Toastbrot, Scheibe;pão de forma;279;7.7;50.4;4.4;2.8;6.1;1.07
c7180;80p;Pita bread;Pain pita;Pitabrot;;249;8.2;48.8;1.5;3.7;2.5;1.2
c7815;60p;Wheat tortilla wrap;Tortilla de blé;Weizentortilla;;320;8.8;53;7.5;2.9;2.1;1.41
c7263;85p;Soft pretzel;Bretzel moelleux;Laugenbrezel;brezn;330;10.1;54.6;7.1;3.8;3.6;3.35
c7300;9p;Rusk;Biscotte;Zwieback;tosta;394;11;73.2;5.4;4.3;6.9;1.36
b38129;8p;Rice cake;Galette de riz soufflé;Reiswaffel;;371;8;77.5;2.4;3.6;0.4;0.01
c7603;50p;Croissant;Croissant;Croissant;;417;7.2;46.2;22.1;2.4;7.5;1.19
c7730;65p;Chocolate croissant;Pain au chocolat;Schokocroissant;chocolatine;423;8.2;45.4;22.5;3;12.8;0.98
c7746;40;Brioche;Brioche;Brioche;;363;8.4;52.1;13;1.9;13.9;1.04
c32140;50;Oat flakes;Flocons d’avoine;Haferflocken;oats aveia;369;11.4;57.7;7.8;11.2;1;0.01
b41671;250;Porridge with milk;Porridge au lait;Porridge mit Milch;haferbrei papas de aveia;134;6.3;15;4.9;2.2;4.3;0.11
b39335;250;Porridge with water;Porridge à l’eau;Porridge mit Wasser;;71;2.7;10.8;1.4;2.2;0.1;0.03
c32004;50;Muesli;Muesli;Müsli;;433;8.9;63.4;14.3;6.9;19.4;0.44
c32014;30;Corn flakes;Corn flakes;Cornflakes;cereals;372;6.9;82.4;0.7;4.6;4.1;1.82
c32109;50;Chocolate granola;Granola au chocolat;Schoko-Granola;crunchy knuspermüsli;446;9.3;64.7;15.1;6.8;21.5;0.31
c19033;250m;Milk, semi-skimmed;Lait demi-écrémé;Milch, fettarm (1,5 %);leite meio-gordo;48;3.4;5;1.6;0;4.9;0.09
c19016;250m;Milk, whole;Lait entier;Vollmilch (3,5 %);leite gordo;64;3.4;4.8;3.5;0;4.3;0.12
c19050;250m;Milk, skimmed;Lait écrémé;Magermilch;leite magro;34;3.5;5;0;0;4.7;0.09
b38268;250m;Buttermilk;Babeurre (lait ribot);Buttermilch;;39;3.2;4.7;0.6;0;4.7;0.09
c19865;200m;Kefir;Kéfir de lait;Kefir;;61;3.1;4.5;3.4;0;3.4;0.12
b38136;250m;Oat drink;Boisson à l’avoine;Haferdrink;oat milk lait d’avoine hafermilch;29;0.7;4;1;0.5;3.8;0.12
c18900;250m;Soy drink;Boisson au soja;Sojadrink;soya milk lait de soja;42;3.5;1.9;2.1;0.7;0.5;0.05
c18107;250m;Almond drink;Boisson à l’amande;Mandeldrink;almond milk;36;1.1;0.7;3.2;0;0;0.05
c19593;125;Yogurt, plain;Yaourt nature;Naturjoghurt;iogurte;50;3.8;4.3;1.7;0;4;0.1
c19594;125;Yogurt, plain, 0% fat;Yaourt nature 0 %;Naturjoghurt, 0 % Fett;;39;4.1;4.9;0;0;4.6;0.11
c19860;150;Greek-style yogurt;Yaourt à la grecque;Joghurt griechischer Art;iogurte grego;103;3;3.7;8.2;0.1;3.1;0.08
c19542;125;Fruit yogurt;Yaourt aux fruits;Fruchtjoghurt;;88;3.7;10.8;2.8;0.7;10.5;0.1
b38683;150;Skyr;Skyr;Skyr;;64;10.3;3.2;0.8;0.2;3.1;0.08
b38285;250;Low-fat quark;Fromage blanc 0 % (quark);Magerquark;;66;11.8;3.7;0.2;0;3.7;0.08
b39011;150;Quark, 40% fat;Fromage blanc 40 % (quark);Speisequark, 40 %;;159;10.9;2.6;11.4;0;2.6;0.09
c19646;150;Fromage blanc, 3% fat;Fromage blanc 3 %;Quark (Fromage blanc), 3 % Fett;;76;7.1;3.9;3.2;0;3.9;0.09
b38685;200;Cottage cheese;Cottage cheese;Körniger Frischkäse;hüttenkäse;109;13.3;3.6;4.3;0;3.6;0.57
c12115;30;Emmental;Emmental;Emmentaler;queijo;373;27.3;0;28.8;0;0;0.61
c12110;30;Comté;Comté;Comté;;413;27.2;0;33.8;0;0;0.84
c12114;30;Gruyère;Gruyère;Greyerzer;;408;25.8;0.8;33.5;0;0;1.3
c12736;30;Gouda;Gouda;Gouda;;369;24.2;0;30.2;0;0;1.95
c12726;30;Cheddar;Cheddar;Cheddar;;399;24.2;1.2;32.6;0;0.1;1.77
c12001;30;Camembert;Camembert;Camembert;;280;19.1;0;22.5;0;0;1.45
c12020;30;Brie;Brie;Brie;;345;17.3;0.7;30.4;0.1;0.1;1.43
c12120;20;Parmesan;Parmesan;Parmesan;;411;30.5;1.1;31;0;0;1.57
c19590;125;Mozzarella;Mozzarella;Mozzarella;;227;16.1;0.7;17.7;0;0.7;0.6
c12060;50;Feta-style cheese;Fromage type feta;Feta-Käse;hirtenkäse;273;15.1;1.2;22.6;0;0.8;2.51
c12812;30;Goat’s cheese;Bûche de chèvre;Ziegenkäse;queijo de cabra;285;18.4;0;23.3;0;0;1.58
c12500;30;Roquefort;Roquefort;Roquefort;blue cheese bleu;384;19.1;0;33.9;0;0;3.22
c12749;50;Raclette cheese;Fromage à raclette;Raclettekäse;;342;22.9;0;27.5;0;0;1.69
c12068;30;Cream cheese;Fromage à tartiner;Frischkäse;philadelphia;225;6.1;3.3;20.7;0;3.3;0.9
c16400;10;Butter;Beurre;Butter;manteiga;753;0.6;0.7;83;0;0.7;0.04
c19410;30;Cream, 30% fat;Crème fraîche 30 %;Sahne, 30 %;natas rahm;285;2.3;1.4;29.9;0;1.4;0.07
c22010;55p;Boiled egg;Œuf dur;Ei, gekocht;ovo cozido;134;13.5;0.5;8.6;0;0.5;0.31
c22505;55p;Fried egg;Œuf au plat;Spiegelei;ovo estrelado;157;14.6;1.4;10.4;0;0.3;0.42
c22502;120;Scrambled eggs;Œufs brouillés;Rührei;ovos mexidos;167;11.9;0.4;13;0;0.4;0.48
c22500;120;Omelette;Omelette;Omelett;;196;13.8;0.9;15.3;0;0.3;0.6
c22510;150;Spanish tortilla;Tortilla espagnole;Spanische Tortilla;;165;5.6;11.7;9.9;2.7;1.2;1.06
c36018;130;Chicken breast, cooked;Blanc de poulet cuit;Hähnchenbrust, gebraten;peito de frango;141;30.1;0;2;0;0;0.14
c36005;150;Roast chicken, with skin;Poulet rôti, avec peau;Brathähnchen, mit Haut;frango assado;204;28.9;0;9.9;0;0;0.4
c36306;130;Turkey escalope, cooked;Escalope de dinde cuite;Putenschnitzel, gebraten;peru;124;28.5;0;1.1;0;;0.16
c36205;150;Duck breast, cooked;Magret de canard cuit;Entenbrust, gebraten;;188;26.7;0;9.1;0;0;1.09
c36027;20p;Chicken nugget;Nugget de poulet;Chicken Nugget;;250;15.6;19.4;11.6;2.4;1.3;1.37
c6200;150;Beef steak, cooked;Steak de bœuf cuit;Rindersteak, gebraten;bife;128;27.6;0;1.9;0;0;0.16
c6253;100p;Minced beef patty, 10% fat;Steak haché 10 %;Rinderhacksteak, 10 % Fett;hamburguer;210;26.1;0;11.8;0;0;0.17
c6210;120;Roast beef;Rosbif;Roastbeef;;126;24.1;0.3;3.2;0;0;0
c6564;130;Veal, cooked;Veau cuit;Kalbfleisch, gegart;vitela;164;29.1;0;5.3;0;0;0.19
c21503;130;Leg of lamb, roast;Gigot d’agneau rôti;Lammkeule, gebraten;borrego;169;26.8;0;6.8;0;0;0.19
c28101;130;Pork chop, cooked;Côte de porc cuite;Schweinekotelett, gebraten;costeleta;211;29.6;0;10.3;0;0;0.14
c28301;130;Roast pork;Rôti de porc;Schweinebraten;porco assado;163;30.5;0.7;4.3;0;0;0.08
c34002;130;Rabbit, cooked;Lapin cuit;Kaninchen, gegart;coelho;167;20.5;0.5;9.2;0;0;0.16
c28900;40;Cooked ham;Jambon blanc;Kochschinken;fiambre;113;21;0.8;2.8;0;0.7;1.87
c28800;30;Cured ham;Jambon cru;Rohschinken;presunto serrano;239;25.9;4.3;13.2;0;0.8;5.67
c28725;50;Bacon lardons, cooked;Lardons fumés cuits;Speckwürfel, gebraten;toucinho;277;14.7;4.8;22.1;0;0.9;2.59
c30300;30;Dry sausage;Saucisson sec;Salami, luftgetrocknet;;418;24.2;5.5;33.1;0.7;2.5;4.75
c30350;30;Salami;Salami;Salami;;457;17.7;2.6;41.8;0;0;4.05
c30315;40;Chorizo;Chorizo;Chorizo;chouriço paprikawurst;425;23.5;1.2;36.1;0.9;1.2;4.24
c30789;30;Mortadella;Mortadelle;Mortadella;;310;15.2;0.7;27.4;0;0.7;2.3
c8305;40;Liver pâté;Pâté de foie;Leberpastete;;355;10.8;2.9;33.3;0.2;1.4;1.68
b43786;30;Liver sausage;Saucisse de foie à tartiner;Leberwurst;;236;17.6;0.6;18.1;0.1;0.3;2
c30134;50p;Frankfurter;Saucisse de Francfort;Frankfurter Würstchen;wiener hot dog salsicha;279;13.7;3.4;23.4;0;1;2
c30005;60p;Chipolata, cooked;Chipolata cuite;Chipolata, gebraten;salsicha fresca;283;18.8;0.8;22.4;0;0.4;2.15
c30155;50p;Merguez, cooked;Merguez cuite;Merguez, gebraten;;283;19.8;1.8;21.8;0;1.6;2.33
b44731;110p;Bratwurst, fried;Saucisse à griller (Bratwurst);Bratwurst, gebraten;;252;12.6;0.1;22.3;0.1;0;2.04
b45481;80p;Munich white sausage;Saucisse blanche de Munich;Weißwurst;;258;10.9;0.1;23.8;0.1;0;1.72
b41898;150;Leberkäse, fried;Leberkäse grillé;Leberkäse, gebraten;fleischkäse;271;14.4;0.6;23.2;0;0.6;2.16
b43389;100p;Meatball, pork, fried;Boulette de porc frite;Frikadelle, gebraten;bulette fleischpflanzerl almôndega;297;17.2;8.4;21.4;0.7;1.2;0.88
c25996;130;Salmon, cooked;Saumon cuit;Lachs, gegart;salmão;205;23.2;0.6;12.2;0;0;0.13
c26037;40;Smoked salmon;Saumon fumé;Räucherlachs;;184;22.2;0.1;10.5;0.3;0.1;2.86
c25997;130;Cod, cooked;Cabillaud cuit;Kabeljau, gegart;dorsch;100;23.3;0;0.8;0;0;0.2
c26024;130;Salt cod, cooked;Morue cuite;Klippfisch, gegart;bacalhau cozido;113;26;0;1;0;0;5.8
c26039;80;Tuna, canned in brine;Thon en boîte au naturel;Thunfisch im eigenen Saft;atum;143;26.8;0;3.9;0;0;0.74
c26041;130;Tuna, cooked;Thon cuit;Thunfisch, gegart;;136;29.9;0;1.8;0;0;0.14
c26136;40p;Sardine, grilled;Sardine grillée;Sardine, gegrillt;sardinha assada;194;25.1;0;10.4;0;0;0.35
c26040;80;Sardines in olive oil;Sardines à l’huile d’olive;Sardinen in Olivenöl;;224;23.3;0.1;14.5;0;0;0.79
c26019;130;Mackerel, cooked;Maquereau cuit;Makrele, gegart;cavala;228;21.5;0;15.8;0;0;0.21
c27006;130;Trout, cooked;Truite cuite;Forelle, gegart;truta;183;26.6;0;8.5;0;0;0.17
c27031;130;Sea bream, cooked;Dorade cuite;Goldbrasse, gegart;dourada;148;23.6;0;5.9;0;0;0.18
c26030;100;Breaded fish;Poisson pané;Backfisch;fish fingers fischstäbchen;194;11.9;13.5;10;0.8;0.4;0.84
c10007;100;Prawns, cooked;Crevettes cuites;Garnelen, gekocht;shrimp camarão;91;20.5;0.2;0.8;0;0;1.61
c10013;150;Mussels, cooked;Moules cuites;Miesmuscheln, gekocht;mexilhão;108;17.2;5.1;2.1;0;0;0.8
c10037;130;Squid, cooked;Calamar cuit;Tintenfisch, gegart;lulas;149;32.5;1.6;1.4;0;0;1.86
c10079;130;Octopus, cooked;Poulpe cuit;Krake, gegart;polvo;156;29.8;4.4;2.1;0;0;1.15
c26046;15p;Surimi stick;Bâtonnet de surimi;Surimi-Stick;;117;7.5;11.8;4.3;0.7;2.7;1.77
c25516;350;Pizza (average);Pizza (valeur moyenne);Pizza (Durchschnitt);;234;10;27.4;8.9;2.1;3.6;1.21
c25404;350;Pizza Margherita;Pizza margherita;Pizza Margherita;;224;8.7;29.6;7.4;2.3;3.4;1.14
c25085;350;Pasta bolognese;Pâtes à la bolognaise;Nudeln mit Bolognese;spaghetti;116;5.3;13.6;4.1;1.9;2.6;0.83
c25135;350;Pasta carbonara;Pâtes à la carbonara;Nudeln Carbonara;spaghetti;161;5.9;14.2;8.7;1.2;1.8;0.86
c25081;350;Lasagne with meat;Lasagnes à la viande;Lasagne mit Fleisch;bolognese;134;6.3;13.5;5.7;1.9;2.8;0.97
c25149;200;Cheese ravioli, cooked;Raviolis au fromage cuits;Käseravioli, gekocht;tortellini;226;10;26.8;8.3;1.9;4.4;0.79
c25189;300;Cheese risotto;Risotto au fromage;Käserisotto;;195;5.9;30.9;5.2;0.7;0.6;0.82
c25242;350;Paella;Paëlla;Paella;;135;6.4;22;2.2;0.8;1;1.28
c25088;250;Fried rice, Cantonese style;Riz cantonais;Gebratener Reis;;164;5.5;23.6;4.9;1.7;1.3;0.86
c9085;300;Asian noodles, seasoned;Nouilles asiatiques;Asiatische Nudeln;wok ramen;140;5.1;18.8;4.3;2.8;2;1.2
c25456;25p;Sushi, maki;Sushi, maki;Sushi, Maki;;171;6.7;26.9;3.7;0.9;4.9;0.55
c25174;300;Chicken curry;Poulet au curry;Hähnchencurry;caril;125;10.6;4.1;6.9;1.1;1.9;1.07
c25111;300;Chili con carne;Chili con carne;Chili con Carne;;118;7.1;13;3.4;3.6;2.6;0.93
c25152;350;Couscous with meat;Couscous à la viande;Couscous mit Fleisch;;128;7.6;12.5;4.7;2.5;2;0.78
c25204;300;Chicken tagine;Tajine de poulet;Hähnchen-Tajine;;127;7.5;14.4;3.7;3;6.8;1.17
c25405;150p;Quiche Lorraine;Quiche lorraine;Quiche Lorraine;;269;8.4;21.5;16.4;1.4;2;1.01
c25009;300;Cottage pie;Hachis parmentier;Hackfleisch-Kartoffel-Auflauf;shepherd empadão;138;6;9.4;8.2;1.4;1.5;0.83
c25137;300;Tartiflette;Tartiflette;Tartiflette;;161;6;13.5;8.9;0.8;1.3;0.75
c25003;400;Sauerkraut with meats;Choucroute garnie;Sauerkraut mit Fleisch und Wurst;;109;5.1;2.8;8.1;2.7;0.7;1.39
c25033;300;Beef bourguignon;Bœuf bourguignon;Bœuf bourguignon (Rindfleisch in Rotwein);;84;10.3;4.2;2.6;1.5;2;0.88
c25001;300;Veal stew in white sauce;Blanquette de veau;Kalbsragout;;113;15.4;3.1;4;0.8;0.3;0.74
c25099;350;Cassoulet;Cassoulet;Cassoulet;;161;10.5;10.1;7.9;3.9;1.1;1.05
c25089;130p;Veal cordon bleu;Cordon bleu de veau;Kalbs-Cordon-bleu;;226;14;14.6;12.2;0.8;2.2;1.73
c25509;200;Cheese fondue;Fondue savoyarde;Käsefondue;;237;14.6;3.4;17.1;0.2;0.6;1.28
c25123;300;Moussaka;Moussaka;Moussaka;;147;5.8;5.2;10.8;2.8;3;0.97
c25608;200;Tabbouleh;Taboulé;Taboulé;;179;4.9;23.7;6.7;2.5;4.9;1
c26262;200;Greek salad;Salade grecque;Griechischer Salat;;82;2;1.4;7.1;2;1.4;1.04
c25606;200;Potato salad;Salade de pommes de terre;Kartoffelsalat;;127;2.7;9.9;8.2;1.3;;1.32
c26259;150;Coleslaw;Coleslaw;Krautsalat (Coleslaw);;105;0.9;5.8;8.1;3;4.7;0.88
c26257;100;Grated carrot salad;Carottes râpées;Karottensalat;;74;0.8;5.7;4.8;2.6;4.7;0.71
b46303;200;Potato salad with mayonnaise;Salade de pommes de terre mayonnaise;Kartoffelsalat mit Mayonnaise;;154;1.6;10.1;11.4;1.4;1.1;0.38
b45256;150p;Wiener schnitzel;Escalope viennoise;Wiener Schnitzel;;192;18.7;9.5;8.5;0.8;0.9;0.64
b45665;150p;Breaded pork schnitzel;Escalope de porc panée;Schweineschnitzel, paniert;;220;22.6;7.6;10.6;0.7;0.7;0.53
b45773;200;Currywurst;Currywurst;Currywurst;;202;8.8;8.2;14.7;0.7;8;2.05
b40720;300;Beef goulash;Goulash de bœuf;Rindergulasch;;133;13.2;3;7.5;0.3;0.7;0.69
b45664;250;Sauerbraten with sauce;Sauerbraten (bœuf mariné);Sauerbraten mit Sauce;;238;22.7;1;15.9;0;0.4;0.82
b45427;300;Cheese spaetzle;Spätzle au fromage;Käsespätzle;;155;8;16.6;5.8;1.6;1.8;0.42
b45560;200;Maultaschen;Maultaschen (gros raviolis);Maultaschen;;132;10.4;8;6;2.2;0.6;1.24
b43485;300;Flammkuchen;Flammekueche;Flammkuchen;tarte flambée;233;8.7;23;11.3;1.9;1.8;0.8
b45442;350p;Doner kebab in bread;Sandwich kebab (döner);Döner im Brot;;177;11.2;20;5.3;1.7;1.2;0.63
c25413;110p;Hamburger, fast food;Hamburger, fast-food;Hamburger, Fast Food;;251;13.3;29.5;8.4;1.8;6;1.23
c25414;120p;Cheeseburger, fast food;Cheeseburger, fast-food;Cheeseburger, Fast Food;;290;14;22.3;15.8;1.4;3.9;1.23
c25517;130p;Ham and butter baguette;Sandwich jambon-beurre;Baguette mit Schinken und Butter;sandes;285;11.6;35.1;10.5;1.9;2.4;1.78
c25547;130p;Toasted ham and cheese sandwich;Croque-monsieur;Schinken-Käse-Toast;tosta mista;253;10.6;26.1;11.4;2;2.8;1.58
c25647;180p;Chicken wrap;Wrap au poulet;Hähnchen-Wrap;;222;9.6;23.6;9.2;2.9;2.2;1.18
r1;300;Caldo verde (kale soup);Caldo verde (soupe au chou);Caldo verde (Grünkohlsuppe);sopa;56;1.7;5.4;2.8;1.5;0.8;0.15
r2;300;Bacalhau à Brás (cod and eggs);Bacalhau à Brás (morue, œufs);Bacalhau à Brás (Klippfisch, Ei);;182;12.5;10.4;9.8;1.3;0.6;1.91
r3;70p;Pastel de nata;Pastel de nata;Pastel de nata;custard tart nata;320;5.5;27;21;0.5;8.4;0.59
r4;160p;Bifana (pork sandwich);Bifana (sandwich au porc);Bifana (Schweinefleischbrötchen);;252;19.8;24.6;8;1.6;1.4;0.86
c25969;250;Soup (average);Soupe (valeur moyenne);Suppe (Durchschnitt);sopa;40;1.4;4.8;1.4;0.9;1.6;0.71
c25914;250;Tomato soup;Soupe à la tomate;Tomatensuppe;;36;0.8;5.9;0.9;0.9;3;0.63
c25945;250;Pumpkin soup;Soupe au potiron;Kürbissuppe;;36;0.7;4.5;1.5;1;2.1;0.62
b45429;300;Lentil soup with vegetables;Soupe de lentilles aux légumes;Linsensuppe mit Gemüse;;82;4.5;10;1.9;3.4;1.4;0.72
b45530;300;Pea stew;Potée aux pois;Erbseneintopf;;83;5.1;10;1.4;5;2;0.55
c15000;25;Almonds;Amandes;Mandeln;amêndoa;615;22.6;9.5;51.3;12.5;4.2;0
c15005;25;Walnuts;Noix;Walnüsse;nozes;709;15.7;6.9;67.3;6.7;3;0
c15004;25;Hazelnuts;Noisettes;Haselnüsse;avelã;632;17;7.2;56.9;11.6;4.9;0
c15054;25;Cashews, roasted;Noix de cajou grillées;Cashewkerne, geröstet;caju;618;20.5;21.3;48.1;8.4;6.6;0.01
c15009;25;Pistachios, salted;Pistaches salées;Pistazien, gesalzen;;617;22.3;15.9;49.5;9.3;7.6;1.67
c15002;30;Peanuts, salted;Cacahuètes salées;Erdnüsse, gesalzen;amendoim;635;26.2;14.2;50.8;8.1;4.3;1.26
c15202;20;Peanut butter;Beurre de cacahuète;Erdnussbutter;erdnussmus;643;25.4;17.3;51.4;5;10.5;1.07
c15011;15;Sunflower seeds;Graines de tournesol;Sonnenblumenkerne;;653;25.1;10.1;55.5;6.4;2.6;0.02
c15047;10;Chia seeds;Graines de chia;Chiasamen;;454;19.5;7.7;30.7;34.4;;0.04
c15034;10;Flaxseed;Graines de lin;Leinsamen;;528;22.4;6.5;40.3;24.4;1.6;0.1
c31016;5;Sugar;Sucre;Zucker;açúcar;399;0;99.7;0;0;99.7;0.01
c31008;20;Honey;Miel;Honig;mel;331;0.7;82.1;0;0;81.1;0.01
c31024;20;Strawberry jam;Confiture de fraises;Erdbeermarmelade;konfitüre doce;248;0.3;60.5;0.5;0.7;60.1;0.02
c31032;20;Hazelnut chocolate spread;Pâte à tartiner chocolat-noisettes;Nuss-Nougat-Creme;nutella;549;5;57.9;32.4;3.2;56.2;0.12
c31004;25;Milk chocolate;Chocolat au lait;Milchschokolade;;550;7.5;58.9;30.8;2.9;56.3;0.2
c31074;25;Dark chocolate, 70%;Chocolat noir 70 %;Zartbitterschokolade, 70 %;;591;10.4;26.9;46.3;12.8;17.9;0.02
c31000;50p;Chocolate biscuit bar;Barre chocolatée biscuitée;Schokoriegel mit Keks;twix;492;5.6;61.4;24.1;3.7;43.3;0.33
c31060;25;Jelly sweets;Bonbons gélifiés;Fruchtgummi;gummibärchen haribo gomas;339;4.9;76.9;0.5;1.5;58.4;0.02
c24001;10p;Plain biscuit;Biscuit sec;Keks;bolacha cookie;438;7.1;74.9;11.5;3.3;25.4;0.74
c24684;15p;Chocolate chip cookie;Cookie au chocolat;Schokokeks;;493;6.4;61;23.8;4.3;31.4;0.86
c24015;9p;Butter biscuit;Petit-beurre;Butterkeks;;450;7.8;73.4;13.3;2.5;22;1.04
c31113;25p;Cereal bar with fruit;Barre de céréales aux fruits;Müsliriegel mit Früchten;;379;5.5;74.1;7.1;3.8;29.6;0.63
c24630;25p;Madeleine;Madeleine;Madeleine;;453;5.9;52.4;24.1;1.3;27.3;0.92
c23585;80;Chocolate cake;Gâteau au chocolat;Schokoladenkuchen;bolo;445;5.9;51;24;3.7;28.6;0.42
c23588;80;Yogurt cake;Gâteau au yaourt;Joghurtkuchen;;409;5.9;52;19.1;2.7;27.7;0.89
c23490;120;Apple tart;Tarte aux pommes;Apfeltarte;apfelkuchen;227;2.5;32.7;8.8;3.3;20.7;0.31
c23485;100;Lemon tart;Tarte au citron;Zitronentarte;;319;5.6;43.1;13.6;1;34.1;0.3
c23477;90p;Éclair;Éclair;Éclair;;264;5.8;31.6;11.8;3.9;18.9;0.23
c24666;100p;Mille-feuille;Mille-feuille;Mille-feuille;cremeschnitte;292;3.9;43.7;11.3;0.2;21.1;0.42
c23952;80p;Chocolate muffin;Muffin au chocolat;Schoko-Muffin;;444;5.6;52.5;23;2.4;30.2;0.93
c23880;60p;Doughnut, sugared;Beignet au sucre;Donut mit Zucker;;404;7.3;39.4;23.7;2;10.7;1.11
b45204;70p;Doughnut with jam;Beignet à la confiture;Berliner mit Marmelade;krapfen bola de berlim;329;6.2;44;13.7;2.4;15.6;0.4
c23799;50p;Crêpe, plain;Crêpe nature;Crêpe, ohne Füllung;pfannkuchen panqueca;257;6.3;41.6;6.8;2.2;19.1;0.52
c23850;80p;Waffle;Gaufre;Waffel;;301;8;36.1;13.4;1.9;4.8;0.99
b43691;120;Baked cheesecake (quark);Gâteau au fromage blanc;Käsekuchen;;261;8.4;28.9;12.1;0.7;17.5;0.19
b45579;120;Black Forest cake;Forêt-noire;Schwarzwälder Kirschtorte;;258;4.5;22.5;15.9;1.1;14.5;0.1
b42946;150;Apple strudel;Strudel aux pommes;Apfelstrudel;;220;3.3;30.4;8.6;3.5;15.6;0.09
b39388;50;Christmas stollen;Stollen de Noël;Christstollen;;388;6.3;46.2;17.6;7.6;34;0.7
b43821;40p;Lebkuchen;Pain d’épices (Lebkuchen);Lebkuchen;gingerbread;409;10.6;54.8;15.5;4.1;32.9;0.13
b39744;200;Kaiserschmarrn;Kaiserschmarrn (crêpe brisée);Kaiserschmarrn;;250;8.1;23.4;13.2;1.4;7.4;0.18
b43305;250;Rice pudding with cinnamon;Riz au lait à la cannelle;Milchreis mit Zimt;arroz doce;142;4.8;23.2;3.2;0.6;6.5;0.11
b42958;150;Red berry compote;Compote de fruits rouges;Rote Grütze;;84;1.1;16.8;0.3;2.8;12.6;0.01
c39209;100;Caramel custard;Crème caramel;Karamellpudding;flan pudim;155;4.7;21;5.7;0.3;19.3;0.15
c39210;80;Chocolate mousse;Mousse au chocolat;Schokoladenmousse;;319;7.2;23.8;21.1;2.7;21.4;0.28
c39213;100;Crème brûlée;Crème brûlée;Crème brûlée;leite creme;269;4.3;17.5;20.1;0.3;16.3;0.11
c19698;100;Tiramisu;Tiramisu;Tiramisu;;242;4.3;30.2;9.8;1.2;19.5;0.19
c39527;60;Ice cream;Crème glacée;Eiscreme;glace gelado;171;2.8;25;6.5;1.5;21.5;0.11
c39524;60;Sorbet;Sorbet;Sorbet;;122;0.4;28.7;0.6;1;24.9;0.04
c4004;30;Potato crisps;Chips;Kartoffelchips;;532;6;51;32.7;4.7;1.5;1.35
c38417;30;Tortilla chips;Chips de maïs;Tortillachips;nachos;488;6.7;62.6;22.5;4.3;1.1;0.88
c9230;30;Popcorn, salted;Pop-corn salé;Popcorn, gesalzen;pipocas;477;8.3;50.2;24.6;10.6;2;2.61
c38399;30;Crackers;Biscuits apéritifs;Cracker;;480;10.2;61.2;20.9;3.3;4.4;2.59
b38138;30;Pretzel sticks;Sticks salés;Salzstangen;;389;11.5;73.7;4.3;4.2;2.4;4.03
c17270;10;Olive oil;Huile d’olive;Olivenöl;azeite;899;0.3;0;99.9;0;0;0
c17440;10;Sunflower oil;Huile de tournesol;Sonnenblumenöl;;900;0.3;0;100;0;0;0.03
c17130;10;Rapeseed oil;Huile de colza;Rapsöl;canola;900;0;0;100;0;0;0
c11054;15;Mayonnaise;Mayonnaise;Mayonnaise;maionese;692;1.3;3.4;74.5;0.3;1.2;1.4
c11008;15;Ketchup;Ketchup;Ketchup;;108;1.2;23.7;0.2;1.8;21.1;2.35
c11013;10;Mustard;Moutarde;Senf;mostarda;151;6.9;4.3;11.2;0;1.7;6.3
c11187;20;Salad dressing;Vinaigrette;Salatdressing;molho;303;0.6;6.2;30.5;0.6;4.2;2.33
c11107;100;Tomato sauce;Sauce tomate;Tomatensauce;;79;1.5;7.7;4.2;2.2;5.4;1.17
c11179;40;Pesto;Pesto;Pesto;;370;3.9;6.6;35.4;2.5;3.2;2.64
c11104;15;Soy sauce;Sauce soja;Sojasauce;;40;7.3;1.7;0;0.9;0;13.1
c25620;50;Guacamole;Guacamole;Guacamole;;191;1.8;4.6;17.2;4.8;2.3;1.08
c19863;50;Tzatziki;Tzatziki;Tzatziki;;138;6.1;3.8;10.9;;2.7;0.88
c18004;150m;Coffee, black;Café noir;Kaffee, schwarz;;6;0.3;1.4;0;0;0;0.01
c18071;40m;Espresso;Expresso;Espresso;bica café;7;0.3;1.2;0.2;0;0;0.01
b42261;200m;Cappuccino;Cappuccino;Cappuccino;;50;2.9;3.2;2.8;0.1;3.2;0.07
c18151;200m;Coffee with milk;Café au lait;Milchkaffee;galão meia de leite latte;22;1.4;2.3;0.8;0;2.3;0.06
c18020;200m;Tea, unsweetened;Thé sans sucre;Tee, ungesüßt;chá;0;0.1;0;0;0;0;0
c18104;250m;Hot chocolate;Chocolat chaud;Heiße Schokolade;cacao kakao;66;3.8;9.5;1.4;0;8.7;0.12
c2070;200m;Orange juice;Jus d’orange;Orangensaft;sumo de laranja;45;0.6;9.6;0.1;0.3;9.6;0.01
c2074;200m;Apple juice;Jus de pomme;Apfelsaft;;49;0.2;11.4;0.1;0.2;10.9;0.02
c18018;330m;Cola;Cola;Cola;coca pepsi;40;0;10;0;0;10;0.01
c18010;330m;Lemonade;Limonade;Limonade;sprite;33;0;8.2;0;0.1;8.2;0
c18352;250m;Energy drink;Boisson énergisante;Energydrink;red bull;41;0.1;10.2;0;0.1;10.2;0.1
c18348;500m;Sports drink;Boisson de l’effort;Sportgetränk;isotonic;22;0;5.4;0;0;5;0.08
c5001;330m;Beer;Bière;Bier;cerveja;39;0.4;3.1;0;0;0.1;0
b38299;500m;Wheat beer;Bière de blé;Weizenbier;hefeweizen;42;0.6;2.5;;;0.1;0
b38709;500m;Wheat beer, alcohol-free;Bière de blé sans alcool;Weizenbier, alkoholfrei;;22;0.5;4.7;0;0;2.4;0
b41783;330m;Shandy (beer and lemonade);Panaché;Radler;alster;38;0.2;5.7;0;0;4.7;0.01
c5214;125m;Red wine;Vin rouge;Rotwein;vinho tinto;76;0.2;0;0;0;0;0
c5215;125m;White wine;Vin blanc;Weißwein;vinho branco;55;0.3;0.2;0;0;0.2;0.01
c5207;100m;Champagne;Champagne;Champagner;sekt sparkling espumante;76;0.3;1.4;0;0;1.4;0
c5003;250m;Cider;Cidre;Apfelwein (Cidre);sidra;37;0.1;3.7;0;0;3.2;0.01
c1005;40m;Whisky;Whisky;Whisky;;252;0;0.1;0;0;0.1;0
`;
